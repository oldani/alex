import type { Factory } from "@earendil-works/chord";
import type { UserMessage } from "@earendil-works/pi-ai";
import {
  configure,
  LiveDoc,
  InboxDoc,
  type CommitPublication,
  type Conversation,
  type ConversationId,
  type EntryId,
  type SubmissionId,
  type Tx,
  type UsageState,
} from "@earendil-works/pi-durable";
import {
  defineFacet,
  defineState,
  compile,
  requireOwner,
  ownerMethods,
  domainError,
  invalid,
  broken,
  inVariant,
  textOf,
  type AlexPrincipal,
  type ChatMeta,
  type Ctx,
} from "@alex/app/v1";
import { withoutAbortSignal } from "@alex/app/v1/node";
import {
  harnessOf,
  workerOf,
  HarnessConfig,
  InputGates,
  InputExpansions,
  ContextTally,
  BranchesDoc,
  branchesOf,
  currentConversation,
  metaDraft,
  observeMeta,
  type BranchesState,
} from "@alex/app/v1/worker";
import {
  Chat,
  ChatData,
  DraftData,
  CommentData,
  commentsSchema,
  Transcript,
  TranscriptData,
  draftSchema,
  CHAT_METHODS,
  type ChatBranches,
  type ConfigureChange,
} from "./contract.ts";
import { navigate, readTree, select } from "./branches.ts";
import {
  Conversations,
  type CatalogReport,
} from "../conversations/contract.ts";
import { StatusReport } from "../status/contract.ts";
/** The entry kind a sent message is placed as (`pi.user`'s message, with `{ requestId }` data). */
const USER_ENTRY = "alex.user";
/** The composer's text, persisted in the worker's store. */
const draftCheck = compile(draftSchema);
const Draft = defineState("alex.draft", {
  schema: draftSchema,
  version: 3,
  migrate: (old, from) => {
    // v2 added review comments; v3 returns to text-only without downgrading the document.
    const draft = { text: old.text, updatedAt: old.updatedAt };
    if ((from !== 1 && from !== 2) || !draftCheck.check(draft))
      throw new Error(`Cannot migrate draft from version ${from}`);
    return draft;
  },
  persist: true,
  initial: () => ({ text: "", updatedAt: 0 }),
  checkpointWhen: () => true,
});
/** The owner's unsent review comments, persisted in the worker's store. */
const Comments = defineState("alex.comments", {
  schema: commentsSchema,
  version: 1,
  migrate: (_old, from) => {
    throw new Error(`Cannot migrate comments from version ${from}`);
  },
  persist: true,
  initial: () => ({ comments: [] }),
  checkpointWhen: () => true,
});
const MAX_COMMENTS = 200;
/** One branch's transcript: its view, its context size, and its history in pages. */
const serveTranscript: Factory<typeof TranscriptData, AlexPrincipal> = (
  params,
  self,
) => {
  const harness = harnessOf(self);
  const branch = Number(params.branch) as ConversationId;
  // Fixed by the params: a cached handle is safe here, unlike in `ChatData`.
  const conversation = self.open(
    async (ctx) => {
      const durable = harness().durable;
      const { branches } = await branchesOf(durable, ctx);
      const found =
        branches.some((each) => each.conversation === branch) &&
        (await durable.conversation(branch, ctx));
      if (!found)
        throw broken(domainError("branch_not_found", "Branch not found"));
      return found;
    },
    () => {},
  );
  const view = self.follow((observer, ctx) =>
    harness().durable.observeConversation(branch, observer, ctx),
  );
  const context = self.writable({ contextTokens: 0 });
  const tally = new ContextTally();
  let counted = false;
  self.on(view, async ({ value }, ctx) => {
    if (!counted || !tally.advance(value)) {
      tally.reset(await conversation.value.context(ctx));
      counted = true;
      tally.advance(view.value);
    }
    context.set({ contextTokens: tally.stats.contextTokens });
  });
  return {
    view,
    context: self.derive([context], ([value]) => value),
    entries: async (input, ctx) => {
      const order = input.order ?? "descending";
      const page = await conversation.value.entries(
        {
          order,
          ...(input.min ? { minEntryId: Number(input.min) as EntryId } : {}),
          ...(input.max ? { maxEntryId: Number(input.max) as EntryId } : {}),
        },
        input.limit ?? 50,
        undefined,
        ctx,
      );
      const last = page.items.at(-1),
        next = last && last.id + (order === "descending" ? -1 : 1);
      return {
        items: page.items,
        ...(page.next && next ? { next: String(next) } : {}),
      };
    },
  };
};
/** The store's spend over every branch, as the composer shows it. */
function totals(usage: UsageState) {
  return Object.values(usage.models).reduce(
    (total, model) => ({
      tokens: total.tokens + model.totalTokens,
      cost: total.cost + model.cost.total,
    }),
    { tokens: 0, cost: 0 },
  );
}
/** Whether a commit changed a document of `kind`. */
const changes = (publication: CommitPublication, kind: string) =>
  publication.changes.some(
    (change) => change.type === "document" && change.record.kind === kind,
  );
const serve: Factory<typeof ChatData, AlexPrincipal> = (_params, self) => {
  const harness = harnessOf(self),
    worker = workerOf(self);
  const config = self.registry(HarnessConfig),
    gates = self.registry(InputGates),
    expansions = self.registry(InputExpansions);
  const catalog = self.get(Conversations, {});
  const status = self.get(StatusReport, {});
  const drafts = self.get(DraftData, {});
  const comments = self.get(CommentData, {});
  const document = self.follow((observer, ctx) =>
    observeMeta(harness().durable, observer, ctx),
  );
  const meta = self.derive([document], ([value]): ChatMeta => {
    if (!value) throw new Error("Metadata missing");
    const { titleAttempted: _attempted, ...meta } = value;
    return meta;
  });
  const stats = self.writable({ tokens: 0, cost: 0 });
  const listed = self.writable<BranchesState | undefined>(undefined);
  // Usage and branches, read again after each commit that changes them. An absent `alex.branches` can't be observed
  // as a document, so both follow the store's commits.
  self.open(
    async (ctx) => {
      const durable = harness().durable;
      let reads = Promise.resolve();
      const read = (fn: () => Promise<void>) => {
        reads = reads.then(fn).catch((error) => {
          if (!ctx.abortSignal?.aborted)
            console.error("chat: reading usage or branches failed", error);
        });
        return reads;
      };
      const readUsage = () =>
        read(async () => stats.set(totals(await durable.usage(ctx))));
      const readBranches = () =>
        read(async () => listed.set(await branchesOf(durable, ctx)));
      const observation = durable.observeCommits({
        advance: (publication) => {
          if (changes(publication, "pi.usage")) void readUsage();
          if (changes(publication, BranchesDoc.definition.kind))
            void readBranches();
        },
        end: () => {},
      });
      void readUsage();
      await readBranches();
      return observation;
    },
    (observation) => observation.detach(),
  );
  const branches = self.derive([listed], ([value]): ChatBranches => {
    if (!value) throw new Error("Branches unread");
    return {
      current: String(value.current),
      branches: value.branches.map(({ conversation, label }) => ({
        id: String(conversation),
        label,
      })),
    };
  });
  /** The branch that runs, read at each use: switching changes it. */
  async function running(ctx: Ctx) {
    const durable = harness().durable;
    const id = await currentConversation(durable, ctx);
    const conversation = await durable.conversation(id, ctx);
    if (!conversation) throw new Error("Conversation missing");
    return conversation;
  }
  /**
   * Runs `fn` in one commit on the current branch, checked inside that commit: a switch that committed after the
   * branch was read sends the commit around again, so nothing is ever admitted to a branch that is no longer current.
   */
  async function onCurrent<T>(
    ctx: Ctx,
    fn: (
      tx: Tx,
      conversation: Conversation,
      state: Readonly<BranchesState>,
    ) => Promise<T>,
  ): Promise<T> {
    for (;;) {
      const conversation = await running(ctx);
      const result = await conversation.commit(async (tx) => {
        const state = await tx.doc(BranchesDoc);
        if (state.current !== conversation.id) return { stale: true as const };
        return {
          stale: false as const,
          value: await fn(tx, conversation, state),
        };
      }, ctx);
      if (!result.stale) return result.value;
    }
  }
  /** A submission already admitted for `requestId` on any branch: a retry after a switch is the same request. */
  async function admitted(
    tx: Tx,
    state: Readonly<BranchesState>,
    requestId: string,
  ) {
    for (const { conversation } of state.branches) {
      const found = await tx.submissionByRequest(
        conversation as ConversationId,
        requestId,
      );
      if (found) return found;
    }
    return undefined;
  }
  /** Mirrors the metadata into the catalog, awaited, so the sidebar shows a change before its call answers. */
  async function report(ctx: Ctx, activity: boolean) {
    const { title, titleSource, settled, model, thinking } = meta.value;
    const change: CatalogReport = {
      title,
      titleSource,
      settled,
      model,
      thinking,
      ...(activity ? { updatedAt: Date.now() } : {}),
    };
    await worker().root(async (c) => {
      const target = inVariant(catalog, "worker");
      if (!target) throw new Error("Catalog unavailable");
      await target.report(change, c);
    }, withoutAbortSignal(ctx));
  }
  // A change the previous worker committed but could not report (it crashed in between).
  self.onLive((ctx) => report(ctx, false));
  async function requireModel(model: ChatMeta["model"]) {
    // A missing configuration is a startup bug, not something the owner can fix in Settings.
    const value = config.value;
    if (!value) throw new Error("No model configuration installed");
    const models = value.models();
    if (!models.getModel(model.provider, model.modelId))
      throw domainError(
        "model_unavailable",
        "This model is no longer available. Choose another model.",
      );
    if (!(await models.checkAuth(model.provider).catch(() => undefined)))
      throw domainError(
        "model_unavailable",
        "Connect this model's provider in Settings",
      );
  }
  /**
   * Runs a work-starting method behind the input gates: the worker stays alive meanwhile, and status is pushed
   * before it answers. A gate's release runs after that, so what a gate holds off covers the run's start.
   */
  async function started<T>(ctx: Ctx, fn: () => Promise<T>) {
    return worker().liveness.call(async () => {
      const releases: (() => Promise<void>)[] = [];
      try {
        for (const gate of gates.value.values()) {
          const release = await gate(ctx);
          if (release) releases.push(release);
        }
        const result = await fn();
        await report(ctx, true);
        await status.push({}, ctx);
        return result;
      } finally {
        for (const release of releases)
          await release().catch((error) =>
            console.error("chat: releasing an input gate failed", error),
          );
      }
    });
  }
  /** Runs a branch change: the catalog and the status follow the new current branch before it answers. */
  async function switched<T>(ctx: Ctx, fn: () => Promise<T>) {
    return worker().liveness.call(async () => {
      const result = await fn();
      await report(ctx, false);
      await status.push({}, ctx);
      return result;
    });
  }
  return {
    meta,
    stats: self.derive([stats], ([value]) => value),
    draft: drafts.draft,
    comments: comments.comments,
    branches,
    saveDraft: (input, ctx) => drafts.save(input, ctx),
    addComment: (input, ctx) => comments.add(input, ctx),
    updateComment: (input, ctx) => comments.update(input, ctx),
    removeComment: (input, ctx) => comments.remove(input, ctx),
    tree: (_, ctx) =>
      worker().liveness.call(() => readTree(harness().durable, ctx)),
    navigate: ({ entry }, ctx) =>
      switched(ctx, () =>
        navigate(harness().durable, Number(entry) as EntryId, ctx),
      ),
    select: ({ branch }, ctx) =>
      switched(ctx, () =>
        select(harness().durable, Number(branch) as ConversationId, ctx),
      ),
    send: (input, ctx) =>
      started(ctx, async () => {
        await requireModel(meta.value.model);
        const { submissionId, fresh } = await onCurrent(
          ctx,
          async (tx, conversation, state) => {
            const previous = await admitted(tx, state, input.requestId);
            let content = input.content;
            if (!previous) {
              const expand = (text: string) => {
                for (const expansion of expansions.value.values())
                  text = expansion(text);
                return text;
              };
              content =
                typeof content === "string"
                  ? expand(content)
                  : content.map((part, index) =>
                      index === 0 && part.type === "text"
                        ? { ...part, text: expand(part.text) }
                        : part,
                    );
            }
            if (previous) return { submissionId: previous.id, fresh: false };
            (await metaDraft(tx)).settled = false;
            const id = await conversation.submit(tx, {
              type: "input",
              content,
              requestId: input.requestId,
              // Placed carrying its request ID: a page finds its own message in the transcript by identity.
              entry: { kind: USER_ENTRY, data: { requestId: input.requestId } },
              ...(input.whenBusy ? { whenBusy: input.whenBusy } : {}),
            });
            return { submissionId: id, fresh: true };
          },
        );
        // Sent: the draft it came from is gone on every device. A retry (admitted before) clears nothing, and a
        // draft edited since is kept.
        if (fresh)
          await drafts.clearSent(
            { text: input.typed ?? textOf(input.content) },
            ctx,
          );
        // The comments it carried are gone too. A retry clears them again, so an interruption between admitting the
        // message and this cleanup can't leave them behind; a comment edited since keeps its new text.
        if (input.comments?.length)
          await comments.clearSent({ comments: input.comments }, ctx);
        return { submissionId: String(submissionId) };
      }),
    configure: async (change: ConfigureChange, ctx) => {
      if (change.model) await requireModel(change.model);
      await onCurrent(ctx, async (tx, conversation) => {
        const doc = await metaDraft(tx);
        if (change.settled && (await tx.doc(LiveDoc, conversation.id)).run)
          throw domainError(
            "conversation_busy",
            "Stop the conversation before settling it",
          );
        if (change.title !== undefined) {
          doc.title = change.title.trim();
          doc.titleSource = "user";
        }
        if (change.settled !== undefined) doc.settled = change.settled;
        if (change.model) doc.model = change.model;
        if (change.thinking) doc.thinking = change.thinking;
        await configure(tx, conversation.id, {
          ...(change.model ? { model: change.model } : {}),
          ...(change.thinking ? { thinkingLevel: change.thinking } : {}),
        });
      });
      await report(ctx, true);
      return meta.value;
    },
    stop: async (_, ctx) => {
      // Conversation.abort() discards queued inputs: withdraw them first, so their texts go back to the composer.
      const restored: string[] = [];
      const conversation = await running(ctx);
      const inbox = await harness().durable.snapshot(
        InboxDoc,
        conversation.id,
        ctx,
      );
      for (const item of inbox?.items ?? []) {
        if (item.mode === "write") continue;
        const result = await harness().durable.abortSubmission(
          item.id,
          ctx,
          conversation.id,
        );
        const text = textOf(item.content as UserMessage["content"]);
        if (result === "aborted" && text.trim()) restored.push(text);
      }
      await conversation.abort(ctx);
      await status.push({}, ctx);
      return { restored };
    },
    continue: ({ requestId }, ctx) =>
      started(ctx, async () => {
        await requireModel(meta.value.model);
        const submissionId = await onCurrent(
          ctx,
          async (tx, conversation, state) => {
            const previous = await admitted(tx, state, requestId);
            if (previous) return previous.id;
            (await metaDraft(tx)).settled = false;
            return conversation.submit(tx, { type: "continue", requestId });
          },
        );
        return { submissionId: String(submissionId) };
      }),
    withdraw: async ({ submissionId }, ctx) => {
      const result = await harness().durable.abortSubmission(
        Number(submissionId) as SubmissionId,
        ctx,
        await currentConversation(harness().durable, ctx),
      );
      if (result === "not_found")
        throw domainError("submission_not_found", "Queued message not found");
      return null;
    },
  };
};
export default defineFacet((host) => {
  host.serve(DraftData, (_, self) => {
    const draft = self.state(Draft);
    return {
      draft,
      save: async ({ text }, ctx) => {
        await draft.change((value) => {
          value.text = text;
          value.updatedAt = Date.now();
        }, ctx);
        return null;
      },
      clearSent: async ({ text }, ctx) => {
        await draft.change((value) => {
          if (!value.text || value.text !== text) return;
          value.text = "";
          value.updatedAt = Date.now();
        }, ctx);
        return null;
      },
    };
  });
  host.serve(CommentData, (_, self) => {
    const comments = self.state(Comments);
    return {
      comments,
      add: async (comment, ctx) => {
        await comments.change((value) => {
          const at = value.comments.findIndex((c) => c.id === comment.id);
          if (at >= 0) value.comments[at] = comment;
          else if (value.comments.length >= MAX_COMMENTS)
            throw invalid("args", `At most ${MAX_COMMENTS} comments`);
          else value.comments.push(comment);
        }, ctx);
        return null;
      },
      update: async ({ id, text }, ctx) => {
        await comments.change((value) => {
          const found = value.comments.find((c) => c.id === id);
          if (found) found.text = text;
        }, ctx);
        return null;
      },
      remove: async ({ id }, ctx) => {
        await comments.change((value) => {
          value.comments = value.comments.filter((c) => c.id !== id);
        }, ctx);
        return null;
      },
      clearSent: async ({ comments: sent }, ctx) => {
        const texts = new Map(sent.map((c) => [c.id, c.text]));
        await comments.change((value) => {
          value.comments = value.comments.filter(
            (c) => texts.get(c.id) !== c.text,
          );
        }, ctx);
        return null;
      },
    };
  });
  host.serve(ChatData, serve);
  host.serve(TranscriptData, serveTranscript);
  host.serve(Transcript, ({ conversation: _, branch }, principal, self) => {
    requireOwner(principal);
    const data = self.get(TranscriptData, { branch });
    return {
      variant: "owner",
      members: {
        view: data.view,
        context: data.context,
        ...ownerMethods(data, ["entries"]),
      },
    };
  });
  host.serve(Chat, ({ conversation }, principal, self) => {
    // The server relays an owner's create; owners reach the rest through their own link.
    if (principal.kind !== "server") requireOwner(principal);
    const data = self.get(ChatData, { conversation });
    const methods =
      principal.kind === "server"
        ? Object.fromEntries(CHAT_METHODS.map((name) => [name, data[name]]))
        : ownerMethods(data, CHAT_METHODS);
    return {
      variant: "owner",
      members: {
        meta: data.meta,
        stats: data.stats,
        draft: data.draft,
        comments: data.comments,
        branches: data.branches,
        ...(methods as Pick<typeof data, (typeof CHAT_METHODS)[number]>),
      },
    };
  });
});
