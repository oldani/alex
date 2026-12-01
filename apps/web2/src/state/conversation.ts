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
  onCleanup,
  until,
} from "solid-js";
import type { Toaster } from "@/components/ui/toast";
import type { AppData } from "@/data/app-data";
import { errorText } from "@/lib/errors";
import { uuidv7 } from "@/lib/ids";
import { createRequest, type Request } from "@/lib/request";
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
import type { ReviewRequest } from "./review-form";
import { createTranscriptWindow } from "./transcript-window";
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

/**
 * One conversation's page memory, kept while the owner is elsewhere: its composer text and that text's sync with the
 * server's draft, its unsent messages, and the last error, which may arrive after the owner left.
 */
export type Remembered = {
  text: () => string;
  set(value: string | ((typed: string) => string)): void;
  /** The text as last set, read where tracking it would loop (adopting a server draft). */
  current(): string;
  /** The newest server revision seen or written, and the text last saved or adopted: typing differs from it. */
  sync: { acknowledged: number; base: string };
  outbox: Outbox;
  error: () => string;
  setError(text: string): void;
  /** A search hit to show once the conversation's transcript is on screen. */
  hit: Request<{ branch: number; entry: number }>;
  /** Nothing here the server doesn't have: no unsaved text, message on its way, error or hit to show. */
  idle(): boolean;
  dispose(): void;
};

function remembered(): Remembered {
  // Its own root: it outlives the conversation's state, which comes and goes as the owner switches.
  return createRoot((dispose): Remembered => {
    const [text, setText] = createSignal("", { ownedWrite: true });
    const [error, setError] = createSignal("", { ownedWrite: true });
    // Signal reads lag writes until the next flush: these copies are always the latest.
    let current = "";
    let failed = "";
    const outbox = createOutbox();
    const hit = createRequest<{ branch: number; entry: number }>();
    const sync = { acknowledged: 0, base: "" };
    const entry: Remembered = {
      text,
      set(value) {
        current = typeof value === "function" ? value(current) : value;
        setText(current);
      },
      current: () => current,
      sync,
      outbox,
      error,
      setError(value: string) {
        failed = value;
        setError(value);
      },
      hit,
      idle: () =>
        outbox.idle() &&
        current === entry.sync.base &&
        !failed &&
        !hit.waiting(),
      dispose,
    };
    return entry;
  });
}

/** What lives in page memory: each conversation's, and what a project preview or the last review leaves. */
export function createConversationMemory() {
  /** The model of the last review this page started: the next one starts with it. */
  const [lastReviewModel, setLastReviewModel] = createRoot(() =>
    createSignal<
      { model: ModelSelection; thinking: ThinkingLevel } | undefined
    >(undefined, { ownedWrite: true }),
  );
  const previews = createPreviewComments();
  const conversations = new Map<string, Remembered>();
  return {
    /** Comments on a project's checkout, before a conversation starts there. */
    previews,
    lastReviewModel,
    setLastReviewModel,
    conversation(id: string) {
      let entry = conversations.get(id);
      if (!entry) conversations.set(id, (entry = remembered()));
      return entry;
    },
    /**
     * Forgets conversation `id` when the owner leaves it with nothing the server lacks. Coming back starts over, and
     * the server's draft fills the composer again.
     */
    release(id: string) {
      const entry = conversations.get(id);
      if (!entry?.idle()) return;
      conversations.delete(id);
      entry.dispose();
    },
  };
}
export type ConversationMemory = ReturnType<typeof createConversationMemory>;

/** Puts `restored` texts back ahead of what's typed now, each its own paragraph. */
export const restoreText = (restored: readonly string[], typed: string) =>
  [...restored, typed].filter((part) => part.trim()).join("\n\n");

/** What a server draft revision does to the composer: adopt it, unless the composer has unsaved edits. */
export function receiveDraft(
  sync: Remembered["sync"],
  server: ChatDraft,
  composer: string,
): { sync: Remembered["sync"]; adopt?: string } {
  if (server.updatedAt <= sync.acknowledged) return { sync };
  if (composer !== sync.base && composer !== server.text)
    return { sync: { ...sync, acknowledged: server.updatedAt } };
  return {
    sync: { acknowledged: server.updatedAt, base: server.text },
    ...(composer === server.text ? {} : { adopt: server.text }),
  };
}

export type SendMode = "steer" | "followUp";

/**
 * The open conversation on `/c/:id`: its worker state, transcript rows, composer and commands. It lives as long as the
 * owner stays on it: switching disposes it with every hold and late callback, and makes the next one. What must
 * outlast a visit (unsent messages, the composer, the last error) lives in `memory`.
 */
export function createConversationState(options: {
  data: AppData;
  memory: ConversationMemory;
  toaster: Toaster;
  id: string;
}) {
  const { data, memory, toaster, id } = options;
  const routed = () => id;
  const held = data.chat.useConversation(id);
  /** The worker's state and commands, with the current branch's transcript as the page holds it. */
  const chat = {
    ...held,
    ...createTranscriptWindow(held.branch, held.branches),
  };
  const row = data.conversations.useRow(routed);
  const artifacts = data.artifacts.useArtifacts(routed);
  /** The review this conversation is, if it is one. */
  const review = data.reviews.useReview(routed);
  const reviews = data.reviews.useReviews(routed);
  const comments = createConversationComments(chat);
  /** The conversation's own folder, unwatched: comments are checked against it before they're sent. */
  const folder = data.checkout.useFiles(() => ({
    conversation: id,
    watch: false,
  }));
  const completions = createCompletions(data, () => ({ conversation: id }));
  const entry = memory.conversation(id);
  onCleanup(() => memory.release(id));
  const outbox = entry.outbox;
  /** A new review asked for from `/review`, for this conversation's Reviews view. */
  const reviewRequest = createRequest<ReviewRequest>();

  const live = () =>
    chat.status() === "live" && data.connection().kind === "connected";
  createEffect(live, (on) => {
    outbox.connect(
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
              entry.setError(errorText(reason));
            },
          }
        : undefined,
    );
    return () => outbox.connect(undefined);
  });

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
    outbox.messages().filter((m) => !shownByServer(m)),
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
  createEffect(chat.draft, (server) => {
    if (!server) return;
    const result = receiveDraft(entry.sync, server, entry.current());
    entry.sync = result.sync;
    if (result.adopt !== undefined) entry.set(result.adopt);
  });
  createEffect(
    () => ({ value: entry.text(), on: live() }),
    ({ value, on }) => {
      if (!on || value === entry.sync.base) return;
      const timer = setTimeout(() => {
        entry.sync = { ...entry.sync, base: value };
        // A lost save is retried by the next keystroke; the text stays here either way.
        chat.saveDraft(value).catch(() => {});
      }, SAVE_AFTER_MS);
      return () => clearTimeout(timer);
    },
  );

  const [chosen, setChosen] = createOptimistic<
    { model: ModelSelection; thinking: ThinkingLevel } | undefined
  >(undefined);
  const configure = action(function* (
    model: ModelSelection,
    thinking: ThinkingLevel,
  ) {
    setChosen({ model, thinking });
    try {
      const meta: ChatMeta = yield chat.configure({ model, thinking });
      const said = (value: ChatMeta | undefined) =>
        !!value &&
        value.model.provider === model.provider &&
        value.model.modelId === model.modelId &&
        value.thinking === thinking;
      // The answer says the change landed; keep showing it until the watched meta says so too, briefly.
      if (said(meta))
        yield until(() => said(chat.meta()), {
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
    if (pick) return pick;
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
      all?.find((w) => w.id === id) ??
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

  /**
   * Queues `content`: it shows at once and goes out whenever the conversation is connected. The composer clears only
   * while it still holds `typed`, what was sent: typing since then stays.
   */
  function enqueue(
    content: string,
    mode: SendMode,
    typed: string,
    extra?: Pick<Outgoing, "typed" | "comments">,
  ) {
    entry.setError("");
    outbox.add({ id: uuidv7(), text: content, whenBusy: mode, ...extra });
    if (entry.current() !== typed) return;
    // The worker clears its draft with the send: there's nothing left to save.
    entry.sync = { ...entry.sync, base: "" };
    entry.set("");
  }

  async function run<T>(work: () => Promise<T>): Promise<T | undefined> {
    entry.setError("");
    try {
      return await work();
    } catch (reason) {
      entry.setError(errorText(reason));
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
    reviewRequest,
    /** Its own folder, unwatched: what the top bar counts as its changes. */
    folder,
    /** A search hit to show in the transcript. */
    hit: entry.hit,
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
    error: () => entry.error() || chat.transcriptError(),
    clearError: () => entry.setError(""),
    text: entry.text,
    setText: (value: string) => entry.set(value),
    refreshCheckout: () => checkout.refresh().catch(() => {}),
    send: (content: string, mode: SendMode) => enqueue(content, mode, content),
    tray,
    /** Sends what the owner typed with the tray's comments after it, in a `<review-comments>` block. */
    async sendWithComments(typed: string, mode: SendMode) {
      const carried = tray();
      if (!carried.length) return enqueue(typed, mode, typed);
      // A folder read after a switch is refused, and its comments count as current: they still carry their quotes.
      const outdated = await outdatedComments(folder, carried);
      const message = commentsMessage(typed, carried, outdated);
      const over = message.length - MAX_MESSAGE;
      if (over > 0) {
        entry.setError(
          `This message is ${over.toLocaleString()} characters too long. Remove some comments or shorten them.`,
        );
        return;
      }
      enqueue(message, mode, typed, {
        typed,
        comments: carried.map(({ id: commentId, text }) => ({
          id: commentId,
          text,
        })),
      });
    },
    stop: () => {
      const restore = (texts: readonly string[]) => {
        if (texts.length) entry.set((typed) => restoreText(texts, typed));
      };
      restore(outbox.takeUnsent().map((m) => m.typed ?? m.text));
      return run(async () => restore((await chat.stop()).restored));
    },
    continueRun: () => run(() => chat.continueRun(uuidv7())),
    withdraw: (submissionId: string) => run(() => chat.withdraw(submissionId)),
    /** Continues at `at` (Edit, Branch from here); the picked user message's text replaces the composer's. */
    branchAt: (at: number) =>
      run(async () => {
        const result = await chat.navigate(at);
        if (result.text !== null) entry.set(result.text);
        return result;
      }),
    selectBranch: (branch: string) =>
      run(async () => {
        if (branch !== chat.branches()?.current) await chat.select(branch);
      }),
    rename: (title: string) => run(() => data.conversations.rename(id, title)),
    settled: () => row()?.settled ?? chat.meta()?.settled ?? false,
    setSettled: (settled: boolean) =>
      run(() => data.conversations.settle(id, settled)),
    retryWorker: () => {
      chat.retry();
      return run(() => data.conversations.retryWorker(id));
    },
    /** The newest entry this owner read, from the catalog's row. */
    readThrough: () => row()?.readThrough,
    markRead: (through: number) =>
      data.conversations.markRead(id, through).catch(() => {}),
  };
}

export type ConversationState = ReturnType<typeof createConversationState>;

/** The conversation on `/c/:id`, provided only around the parts of the page that belong to it. */
export const ConversationContext = createContext<ConversationState>();
