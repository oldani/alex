import type { ChatMeta } from "@alex/app/v1";
import type { ChatDraft } from "@plugins/chat/contract";
import type { ModelSelection, ThinkingLevel } from "@plugins/settings/contract";
import {
  action,
  createContext,
  createEffect,
  createMemo,
  createOptimistic,
  createRoot,
  createSignal,
  until,
} from "solid-js";
import type { Toaster } from "@/components/ui/toast";
import type { AppData } from "@/data/app-data";
import { errorText } from "@/lib/errors";
import { uuidv7 } from "@/lib/ids";
import {
  createConversationComments,
  createPreviewComments,
} from "./comment-store";
import { createCompletions } from "./completions";
import { commentsMessage, MAX_MESSAGE, outdatedComments } from "./comments";
import { gitBranchControl, type GitBranchControl } from "./git-branch-control";
import {
  clampThinking,
  rememberedThinking,
  rememberThinking,
  sameModel,
  selectionOf,
  type ModelChoice,
} from "./model-choice";
import { createOutbox, type Outbox, type Outgoing } from "./outbox";
import {
  isBusy,
  placedRequests,
  queued,
  toItems,
  withBranchPoints,
  type RenderItem,
  type UserItem,
} from "./transcript";

const SAVE_AFTER_MS = 500;
/** How long a model choice stays shown waiting for the conversation's own meta to echo it. */
const ECHO_MS = 5000;

/** Each conversation's composer text and its sync with the server's draft, kept for the page's life. */
type Composed = {
  text: () => string;
  set(value: string | ((typed: string) => string)): void;
  /** The text as last set, read where tracking it would loop (adopting a server draft). */
  current(): string;
  /** The newest server revision seen or written, and the text last saved or adopted: typing differs from it. */
  sync: { acknowledged: number; base: string };
};

function composedText(): Composed {
  const [text, setText] = createRoot(() =>
    createSignal("", { ownedWrite: true }),
  );
  // Signal reads lag writes until the next flush: this copy is always the latest.
  let current = "";
  return {
    text,
    set(value) {
      current = typeof value === "function" ? value(current) : value;
      setText(current);
    },
    current: () => current,
    sync: { acknowledged: 0, base: "" },
  };
}

/** What lives in page memory per conversation: unsent messages and the composer text. */
export function createConversationMemory() {
  /** The model of the last review this page started: the next one starts with it. */
  const [lastReviewModel, setLastReviewModel] = createRoot(() =>
    createSignal<
      { model: ModelSelection; thinking: ThinkingLevel } | undefined
    >(undefined, { ownedWrite: true }),
  );
  const outboxes = new Map<string, Outbox>();
  const previews = createPreviewComments();
  const composed = new Map<string, Composed>();
  return {
    /** Comments on a project's checkout, before a conversation starts there. */
    previews,
    lastReviewModel,
    setLastReviewModel,
    outbox(id: string) {
      let outbox = outboxes.get(id);
      // Their own roots: they outlive whichever computation asked first.
      if (!outbox)
        outboxes.set(id, (outbox = createRoot(() => createOutbox())));
      return outbox;
    },
    composed(id: string) {
      let entry = composed.get(id);
      if (!entry) composed.set(id, (entry = composedText()));
      return entry;
    },
  };
}
export type ConversationMemory = ReturnType<typeof createConversationMemory>;

/** Puts `restored` texts back ahead of what's typed now, each its own paragraph. */
export const restoreText = (restored: readonly string[], typed: string) =>
  [...restored, typed].filter((part) => part.trim()).join("\n\n");

/** What a server draft revision does to the composer: adopt it, unless the composer has unsaved edits. */
export function receiveDraft(
  sync: Composed["sync"],
  server: ChatDraft,
  composer: string,
): { sync: Composed["sync"]; adopt?: string } {
  if (server.updatedAt <= sync.acknowledged) return { sync };
  if (composer !== sync.base && composer !== server.text)
    return { sync: { ...sync, acknowledged: server.updatedAt } };
  return {
    sync: { acknowledged: server.updatedAt, base: server.text },
    ...(composer === server.text ? {} : { adopt: server.text }),
  };
}

export type SendMode = "steer" | "followUp";

/** The open conversation on `/c/:id`: its worker state, transcript rows, composer and commands. */
export function createConversationState(options: {
  data: AppData;
  memory: ConversationMemory;
  toaster: Toaster;
  id: () => string | undefined;
}) {
  const { data, memory, toaster, id } = options;
  const chat = data.chat.useConversation(id);
  const row = data.conversations.useRow(id);
  const artifacts = data.artifacts.useArtifacts(id);
  /** The review this conversation is, if it is one. */
  const review = data.reviews.useReview(id);
  const reviews = data.reviews.useReviews(id);
  const comments = createConversationComments(chat);
  /** The conversation's own folder, unwatched: comments are checked against it before they're sent. */
  const folder = data.checkout.useFiles(() => {
    const value = id();
    return value ? { conversation: value, watch: false } : undefined;
  });
  const completions = createCompletions(data, () => {
    const value = id();
    return value ? { conversation: value } : undefined;
  });
  // An error belongs to the conversation it happened in: another one's late refusal never shows here.
  const [failure, setFailure] = createSignal<
    { conversation: string; text: string } | undefined
  >(undefined, { ownedWrite: true });
  const error = () => {
    const value = failure();
    return value && value.conversation === id() ? value.text : "";
  };
  const failIn = (conversation: string | undefined, text: string) =>
    setFailure(conversation ? { conversation, text } : undefined);

  const outbox = createMemo(() => {
    const value = id();
    return value ? memory.outbox(value) : undefined;
  });
  const composed = createMemo(() => {
    const value = id();
    return value ? memory.composed(value) : undefined;
  });
  const text = () => composed()?.text() ?? "";
  const setText = (value: string) => composed()?.set(value);

  const live = () =>
    chat.status() === "live" && data.connection().kind === "connected";
  createEffect(
    () => ({
      box: outbox(),
      entry: composed(),
      conversation: id(),
      on: live(),
    }),
    ({ box, entry, conversation, on }) => {
      if (!box || !entry) return;
      box.connect(
        on
          ? {
              send: (message) =>
                chat.send({
                  content: message.text,
                  requestId: message.id,
                  whenBusy: message.whenBusy,
                  ...(message.typed === undefined
                    ? {}
                    : { typed: message.typed }),
                  ...(message.comments
                    ? { comments: message.comments.map((c) => ({ ...c })) }
                    : {}),
                }),
              // Back into the composer that sent it, wherever the owner is now.
              restore: (message, reason) => {
                entry.set((typed) =>
                  restoreText([message.typed ?? message.text], typed),
                );
                failIn(conversation, errorText(reason));
              },
            }
          : undefined,
      );
      return () => box.connect(undefined);
    },
  );

  const shown = createMemo(() => {
    const view = chat.view();
    return {
      placed: placedRequests(view),
      queued: new Set(queued(view).map((item) => String(item.id))),
    };
  });
  const shownByServer = (message: Outgoing) =>
    shown().placed.has(message.id) ||
    (message.sent !== undefined &&
      shown().queued.has(message.sent.submissionId));
  const running = createMemo(() => isBusy(chat.view()));
  const pending = createMemo(() =>
    (outbox()?.messages() ?? []).filter((m) => !shownByServer(m)),
  );
  const items = createMemo((): RenderItem[] =>
    withBranchPoints([
      ...toItems(chat.view()),
      ...pending().map((message): UserItem => ({
        kind: "user",
        key: `outgoing:${message.id}`,
        content: message.text,
        ...(!message.sent
          ? { outgoing: "sending" as const }
          : running() && message.whenBusy === "followUp"
            ? { outgoing: "queued" as const }
            : {}),
      })),
    ]),
  );
  /** The comments the next message carries: not those a message on its way already carries. */
  const tray = createMemo(() => {
    const inFlight = new Set(
      pending().flatMap((m) => m.comments?.map((c) => c.id) ?? []),
    );
    return comments.comments().filter((c) => !inFlight.has(c.id));
  });
  /** Inputs queued behind the run that this page doesn't show as outgoing messages already. */
  const queue = createMemo(() => {
    const mine = new Set(
      pending().flatMap((m) => (m.sent ? [m.sent.submissionId] : [])),
    );
    return queued(chat.view()).filter((item) => !mine.has(String(item.id)));
  });

  // The composer and the server's draft: another device's typing fills the composer unless it has unsaved edits.
  createEffect(
    () => ({ entry: composed(), server: chat.draft() }),
    ({ entry, server }) => {
      if (!entry || !server) return;
      const result = receiveDraft(entry.sync, server, entry.current());
      entry.sync = result.sync;
      if (result.adopt !== undefined) entry.set(result.adopt);
    },
  );
  createEffect(
    () => ({ entry: composed(), value: text(), on: live() }),
    ({ entry, value, on }) => {
      if (!entry || !on || value === entry.sync.base) return;
      const timer = setTimeout(() => {
        entry.sync = { ...entry.sync, base: value };
        // A lost save is retried by the next keystroke; the text stays here either way.
        chat.saveDraft(value).catch(() => {});
      }, SAVE_AFTER_MS);
      return () => clearTimeout(timer);
    },
  );

  const [chosen, setChosen] = createOptimistic<
    | { conversation: string; model: ModelSelection; thinking: ThinkingLevel }
    | undefined
  >(undefined);
  const configure = action(function* (
    model: ModelSelection,
    thinking: ThinkingLevel,
  ) {
    const conversation = id();
    if (!conversation) return;
    setChosen({ conversation, model, thinking });
    try {
      const meta: ChatMeta = yield chat.configure({ model, thinking });
      const said = (value: ChatMeta | undefined) =>
        !!value &&
        value.model.provider === model.provider &&
        value.model.modelId === model.modelId &&
        value.thinking === thinking;
      // The answer says the change landed; keep showing it until the watched meta says so too, briefly.
      if (said(meta))
        yield until(() => id() !== conversation || said(chat.meta()), {
          timeout: ECHO_MS,
        }).catch(() => {});
    } catch (reason) {
      toaster(`Couldn't change the model. ${errorText(reason)}`, {
        duration: 5000,
      });
    }
  });
  const requested = () => {
    const pick = chosen();
    if (pick && pick.conversation === id()) return pick;
    const meta = chat.meta();
    return meta ? { model: meta.model, thinking: meta.thinking } : undefined;
  };
  const model = createMemo(() => {
    const want = requested()?.model;
    return want
      ? data.providers.models()?.find((info) => sameModel(info, want))
      : undefined;
  });
  const models: ModelChoice = {
    models: () => data.providers.models(),
    model,
    thinking: () => {
      const info = model();
      const want = requested()?.thinking;
      return info && want ? clampThinking(info.thinkingLevels, want) : null;
    },
    levelFor: (info) => {
      const now = model();
      const want = requested()?.thinking;
      return now && want && sameModel(info, selectionOf(now))
        ? clampThinking(info.thinkingLevels, want)
        : rememberedThinking(info, data.settings.values());
    },
    choose(selection, level) {
      const info = data.providers
        .models()
        ?.find((m) => sameModel(m, selection));
      const thinking =
        level ??
        (info ? rememberedThinking(info, data.settings.values()) : "medium");
      void configure(selection, thinking);
      if (level !== undefined) rememberThinking(data, info, level);
    },
  };

  /** Its own worktree, or the one it works in: a review shares the reviewed conversation's. */
  const worktree = createMemo(() => {
    const all = data.worktrees.worktrees();
    const parent = review()?.parent;
    return (
      all?.find((w) => w.id === id()) ??
      (parent ? all?.find((w) => w.id === parent) : undefined)
    );
  });
  const project = createMemo(() => {
    const projectId = chat.meta()?.projectId;
    return projectId
      ? data.projects.projects()?.find((p) => p.id === projectId)
      : undefined;
  });
  /** The project's own checkout, unwatched, to switch its branch from here. */
  const checkout = data.checkout.useFiles(() => {
    const p = project();
    return p && !p.missing && !worktree()
      ? { project: p.id, watch: false }
      : undefined;
  });
  const branch = createMemo((): GitBranchControl | undefined => {
    const meta = chat.meta();
    if (!meta) return undefined;
    const wt = worktree();
    if (wt)
      return {
        kind: "fixed",
        icon: "branch",
        label: wt.branch,
        reason: "A worktree stays on its own git branch",
      };
    if (meta.projectId && !project())
      return {
        kind: "fixed",
        icon: "folder",
        label: "Project removed",
        reason: "This folder isn't a project's checkout",
      };
    return gitBranchControl({
      project: project(),
      repo: checkout.repo(),
      worktree: false,
      base: "",
      setBase: () => {},
      baseError: "",
      switchBranch: (name) => checkout.switchBranch(name),
    });
  });

  const disabledReason = createMemo(() => {
    const all = data.providers.models();
    if (!all) return "Loading models…";
    if (!all.length) return "Connect a provider to start.";
    const want = requested()?.model;
    if (want && !model()) {
      const provider =
        data.providers.statuses()?.find((p) => p.id === want.provider)?.name ??
        want.provider;
      return `${provider} ${want.modelId} isn't available. Choose another model.`;
    }
    if (project()?.missing)
      return "Project folder not found. Start a new conversation.";
    const wt = worktree();
    if (wt?.state === "removed" || wt?.missing)
      return "This conversation's worktree was removed. Start a new conversation.";
    return "";
  });

  /** Queues `content`: it shows at once and goes out whenever the conversation is connected. */
  /** The conversation on screen's outbox and composer: a send goes where it was typed, even after an await. */
  const origin = () => {
    const conversation = id();
    const box = outbox();
    const entry = composed();
    return conversation && box && entry
      ? { conversation, box, entry }
      : undefined;
  };

  /**
   * Queues `content` in `from`'s outbox: it shows at once and goes out whenever that conversation is connected. The
   * composer clears only while it still holds `typed`, what was sent: typing since then stays.
   */
  function enqueue(
    from: NonNullable<ReturnType<typeof origin>>,
    content: string,
    mode: SendMode,
    typed: string,
    extra?: Pick<Outgoing, "typed" | "comments">,
  ) {
    failIn(from.conversation, "");
    from.box.add({ id: uuidv7(), text: content, whenBusy: mode, ...extra });
    if (from.entry.current() !== typed) return;
    // The worker clears its draft with the send: there's nothing left to save.
    from.entry.sync = { ...from.entry.sync, base: "" };
    from.entry.set("");
  }

  function send(content: string, mode: SendMode) {
    const from = origin();
    if (from) enqueue(from, content, mode, content);
  }

  async function run<T>(work: () => Promise<T>): Promise<T | undefined> {
    const conversation = id();
    failIn(conversation, "");
    try {
      return await work();
    } catch (reason) {
      failIn(conversation, errorText(reason));
      return undefined;
    }
  }

  return {
    id,
    chat,
    row,
    artifacts,
    review,
    reviews,
    completions,
    comments,
    items,
    queue,
    running,
    /** Running, or about to: a message from here hasn't reached the transcript yet. */
    working: () => running() || pending().length > 0,
    worktree,
    project,
    models,
    branch,
    disabledReason,
    error: () => error() || chat.transcriptError(),
    clearError: () => setFailure(undefined),
    text,
    setText,
    refreshCheckout: () => checkout.refresh().catch(() => {}),
    send,
    tray,
    /** Sends what the owner typed with the tray's comments after it, in a `<review-comments>` block. */
    async sendWithComments(typed: string, mode: SendMode) {
      const from = origin();
      if (!from) return;
      const carried = tray();
      if (!carried.length) return enqueue(from, typed, mode, typed);
      // A folder read after a switch is refused, and its comments count as current: they still carry their quotes.
      const outdated = await outdatedComments(folder, carried);
      const message = commentsMessage(typed, carried, outdated);
      const over = message.length - MAX_MESSAGE;
      if (over > 0) {
        failIn(
          from.conversation,
          `This message is ${over.toLocaleString()} characters too long. Remove some comments or shorten them.`,
        );
        return;
      }
      enqueue(from, message, mode, typed, {
        typed,
        comments: carried.map(({ id: commentId, text }) => ({
          id: commentId,
          text,
        })),
      });
    },
    stop: () => {
      const entry = composed();
      const restore = (texts: readonly string[]) => {
        if (texts.length) entry?.set((typed) => restoreText(texts, typed));
      };
      restore((outbox()?.takeUnsent() ?? []).map((m) => m.typed ?? m.text));
      return run(async () => restore((await chat.stop()).restored));
    },
    continueRun: () => run(() => chat.continueRun(uuidv7())),
    withdraw: (submissionId: string) => run(() => chat.withdraw(submissionId)),
    /** Continues at `entry` (Edit, Branch from here); the picked user message's text replaces the composer's. */
    branchAt: (entry: number) => {
      const target = composed();
      return run(async () => {
        const result = await chat.navigate(entry);
        if (result.text !== null) target?.set(result.text);
        return result;
      });
    },
    selectBranch: (branch: string) =>
      run(() =>
        branch === chat.branches()?.current
          ? Promise.resolve()
          : chat.select(branch),
      ),
    rename: (title: string) => {
      const value = id();
      if (value) return run(() => data.conversations.rename(value, title));
      return Promise.resolve(undefined);
    },
    settled: () => row()?.settled ?? chat.meta()?.settled ?? false,
    setSettled: (settled: boolean) => {
      const value = id();
      if (value) return run(() => data.conversations.settle(value, settled));
      return Promise.resolve(undefined);
    },
    retryWorker: () => {
      const value = id();
      chat.retry();
      if (value) return run(() => data.conversations.retryWorker(value));
      return Promise.resolve(undefined);
    },
    /** The newest entry this owner read, from the catalog's row. */
    readThrough: () => row()?.readThrough,
    markRead: (conversation: string, through: number) =>
      data.conversations.markRead(conversation, through).catch(() => {}),
  };
}

export type ConversationState = ReturnType<typeof createConversationState>;

/** The conversation on `/c/:id`, held once by the layout for the transcript and the right column. */
export const ConversationContext = createContext<ConversationState>();
