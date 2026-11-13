import type { Factory } from "@earendil-works/chord";
import type { UserMessage } from "@earendil-works/pi-ai";
import {
  configure,
  LiveDoc,
  InboxDoc,
  ROOT_CONVERSATION_ID,
  type EntryId,
  type SubmissionId,
  type UsageState,
} from "@earendil-works/pi-durable";
import {
  defineFacet,
  defineState,
  requireOwner,
  ownerMethods,
  domainError,
  invalid,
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
  ConversationDoc,
  ContextTally,
} from "@alex/app/v1/worker";
import {
  Chat,
  ChatData,
  DraftData,
  draftSchema,
  CHAT_METHODS,
  MAX_COMMENT_LINES,
  MAX_COMMENTS,
  type ChatDraft,
  type ConfigureChange,
} from "./contract.ts";
import {
  Conversations,
  type CatalogReport,
} from "../conversations/contract.ts";
import { StatusReport } from "../status/contract.ts";
/** The entry kind a sent message is placed as (`pi.user`'s message, with `{ requestId }` data). */
const USER_ENTRY = "alex.user";
/** The composer's text, persisted in the worker's store. */
const Draft = defineState("alex.draft", {
  schema: draftSchema,
  version: 2,
  persist: true,
  initial: () => ({ text: "", comments: [], updatedAt: 0 }),
  checkpointWhen: () => true,
});
const serve: Factory<typeof ChatData, AlexPrincipal> = (_params, self) => {
  const harness = harnessOf(self),
    worker = workerOf(self);
  const config = self.registry(HarnessConfig),
    gates = self.registry(InputGates),
    expansions = self.registry(InputExpansions);
  const catalog = self.get(Conversations, {});
  const status = self.get(StatusReport, {});
  const drafts = self.get(DraftData, {});
  const root = self.open(
    async (ctx) => {
      const c = await harness().durable.conversation(ROOT_CONVERSATION_ID, ctx);
      if (!c) throw new Error("Conversation missing");
      return c;
    },
    () => {},
  );
  const view = self.follow((observer, ctx) =>
    harness().durable.observeConversation(ROOT_CONVERSATION_ID, observer, ctx),
  );
  const document = self.follow((observer, ctx) =>
    harness().durable.observeDoc(
      ConversationDoc,
      ROOT_CONVERSATION_ID,
      observer,
      ctx,
    ),
  );
  const meta = self.derive([document], ([value]): ChatMeta => {
    if (!value) throw new Error("Metadata missing");
    const { titleAttempted: _attempted, ...meta } = value;
    return meta;
  });
  const stats = self.writable({ contextTokens: 0, cost: 0 });
  const tally = new ContextTally();
  let counted = false;
  self.on(view, async ({ value }, ctx) => {
    if (!counted || !tally.advance(value)) {
      tally.reset(await root.value.context(ctx));
      counted = true;
      tally.advance(view.value);
    }
    const usage = value.docs["pi.usage"] as UsageState | undefined;
    const cost = Object.values(usage?.models ?? {}).reduce(
      (sum, model) => sum + model.cost.total,
      0,
    );
    stats.set({ contextTokens: tally.stats.contextTokens, cost });
  });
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
  function entryId<T extends number>(value: string) {
    return Number(value) as T;
  }
  /** Runs a work-starting method: the worker stays alive meanwhile, and status is pushed before it answers. */
  async function started<T>(ctx: Ctx, fn: () => Promise<T>) {
    return worker().liveness.call(async () => {
      const result = await fn();
      await report(ctx, true);
      await status.push({}, ctx);
      return result;
    });
  }
  return {
    view,
    meta,
    stats: self.derive([stats], ([value]) => value),
    draft: drafts.draft,
    saveDraft: (input, ctx) => drafts.save(input, ctx),
    addComment: (input, ctx) => drafts.addComment(input, ctx),
    updateComment: (input, ctx) => drafts.updateComment(input, ctx),
    removeComment: (input, ctx) => drafts.removeComment(input, ctx),
    send: (input, ctx) =>
      started(ctx, async () => {
        for (const gate of gates.value.values()) await gate(ctx);
        await requireModel(meta.value.model);
        const { submissionId, fresh } = await root.value.commit(async (tx) => {
          const previous = await tx.submissionByRequest(
            ROOT_CONVERSATION_ID,
            input.requestId,
          );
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
          (await tx.doc(ConversationDoc, ROOT_CONVERSATION_ID)).settled = false;
          const id = await root.value.submit(tx, {
            type: "input",
            content,
            requestId: input.requestId,
            // Placed carrying its request ID: a page finds its own message in the transcript by identity.
            entry: { kind: USER_ENTRY, data: { requestId: input.requestId } },
            ...(input.whenBusy ? { whenBusy: input.whenBusy } : {}),
          });
          return { submissionId: id, fresh: true };
        }, ctx);
        // Sent: the draft it came from is gone on every device. A retry (admitted before) clears nothing, and a
        // draft edited since is kept.
        if (fresh)
          await drafts.clearSent(
            input.draft ?? { text: textOf(input.content), comments: [] },
            ctx,
          );
        return { submissionId: String(submissionId) };
      }),
    configure: async (change: ConfigureChange, ctx) => {
      if (change.model) await requireModel(change.model);
      await root.value.commit(async (tx) => {
        const doc = await tx.doc(ConversationDoc, ROOT_CONVERSATION_ID);
        if (change.settled && (await tx.doc(LiveDoc, ROOT_CONVERSATION_ID)).run)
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
        await configure(tx, ROOT_CONVERSATION_ID, {
          ...(change.model ? { model: change.model } : {}),
          ...(change.thinking ? { thinkingLevel: change.thinking } : {}),
        });
      }, ctx);
      await report(ctx, true);
      return meta.value;
    },
    stop: async (_, ctx) => {
      // Conversation.abort() discards queued inputs: withdraw them first, so their texts go back to the composer.
      const restored: string[] = [];
      const inbox = await harness().durable.snapshot(
        InboxDoc,
        ROOT_CONVERSATION_ID,
        ctx,
      );
      for (const item of inbox?.items ?? []) {
        if (item.mode === "write") continue;
        const result = await harness().durable.abortSubmission(
          item.id,
          ctx,
          ROOT_CONVERSATION_ID,
        );
        const text = textOf(item.content as UserMessage["content"]);
        if (result === "aborted" && text.trim()) restored.push(text);
      }
      await root.value.abort(ctx);
      await status.push({}, ctx);
      return { restored };
    },
    continue: ({ requestId }, ctx) =>
      started(ctx, async () => {
        await requireModel(meta.value.model);
        const submissionId = await root.value.commit(async (tx) => {
          (await tx.doc(ConversationDoc, ROOT_CONVERSATION_ID)).settled = false;
          return root.value.submit(tx, { type: "continue", requestId });
        }, ctx);
        return { submissionId: String(submissionId) };
      }),
    withdraw: async ({ submissionId }, ctx) => {
      const result = await harness().durable.abortSubmission(
        entryId<SubmissionId>(submissionId),
        ctx,
        ROOT_CONVERSATION_ID,
      );
      if (result === "not_found")
        throw domainError("submission_not_found", "Queued message not found");
      return null;
    },
    entries: async (input, ctx) => {
      const order = input.order ?? "descending";
      const page = await root.value.entries(
        {
          order,
          ...(input.min ? { minEntryId: entryId<EntryId>(input.min) } : {}),
          ...(input.max ? { maxEntryId: entryId<EntryId>(input.max) } : {}),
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
export default defineFacet((host) => {
  host.serve(DraftData, (_, self) => {
    const draft = self.state(Draft);
    /** Changes the draft; a change that edits something is stamped so every device picks it up. */
    const edit = (fn: (value: ChatDraft) => boolean, ctx: Ctx) =>
      draft.change((value) => {
        if (fn(value))
          value.updatedAt = Math.max(Date.now(), value.updatedAt + 1);
      }, ctx);
    return {
      draft,
      addComment: async (comment, ctx) => {
        if (
          comment.end < comment.start ||
          comment.end - comment.start >= MAX_COMMENT_LINES ||
          comment.quote.split("\n").length > MAX_COMMENT_LINES ||
          (comment.view === "file" && comment.side === "deletions")
        )
          throw invalid(
            "args",
            `Select up to ${MAX_COMMENT_LINES} lines on one side`,
          );
        await edit((value) => {
          if (value.comments.some((c) => c.id === comment.id)) return false;
          if (value.comments.length >= MAX_COMMENTS)
            throw domainError(
              "too_many_comments",
              `Up to ${MAX_COMMENTS} review comments`,
            );
          value.comments.push(comment);
          return true;
        }, ctx);
        return null;
      },
      updateComment: async ({ id, text }, ctx) => {
        await edit((value) => {
          const comment = value.comments.find((c) => c.id === id);
          if (comment) comment.text = text;
          return !!comment;
        }, ctx);
        return null;
      },
      removeComment: async ({ id }, ctx) => {
        await edit((value) => {
          const before = value.comments.length;
          value.comments = value.comments.filter((c) => c.id !== id);
          return value.comments.length !== before;
        }, ctx);
        return null;
      },
      save: async ({ text }, ctx) => {
        await edit((value) => {
          value.text = text;
          return true;
        }, ctx);
        return null;
      },
      clearSent: async ({ text, comments }, ctx) => {
        await edit((value) => {
          const before = value.comments.length;
          value.comments = value.comments.filter(
            (c) => !comments.includes(c.id),
          );
          const cleared = !!value.text && value.text === text;
          if (cleared) value.text = "";
          return cleared || value.comments.length !== before;
        }, ctx);
        return null;
      },
    };
  });
  host.serve(ChatData, serve);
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
        view: data.view,
        meta: data.meta,
        stats: data.stats,
        draft: data.draft,
        ...(methods as Pick<typeof data, (typeof CHAT_METHODS)[number]>),
      },
    };
  });
});
