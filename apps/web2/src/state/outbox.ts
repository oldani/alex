import { isChordError, PluginError } from "@earendil-works/chord";
import { createSignal } from "solid-js";

/** Codes that refuse a message for good: sending it again can't help. */
const REFUSING = new Set([
  "model_unavailable",
  "conversation_deleted",
  "worktree_removed",
]);
export const refused = (error: unknown) =>
  isChordError(error, "invalid") ||
  isChordError(error, "forbidden") ||
  (error instanceof PluginError && REFUSING.has(error.code));

export type Outgoing = {
  /** The request ID: a retry of this message is admitted once. */
  readonly id: string;
  /** The whole message: what the owner typed, then the comments it carries. */
  readonly text: string;
  /** What the owner typed, when `text` adds comments to it. */
  readonly typed?: string;
  readonly comments?: readonly { readonly id: string; readonly text: string }[];
  readonly whenBusy: "steer" | "followUp";
  /** Accepted, as this submission. */
  readonly sent?: { readonly submissionId: string };
};

export type Sender = {
  send(message: Outgoing): Promise<{ submissionId: string }>;
  /** Puts a refused message back in the composer, saying why. */
  restore(message: Outgoing, error: unknown): void;
};

/** Failed tries while connected after which a message goes back to the composer. */
export const GIVE_UP = 6;
export const retryDelay = (attempt: number) =>
  Math.min(10_000, 500 * 2 ** attempt);
/** An accepted message the transcript never shows (a dropped steer) stops showing after this. */
const SHOWN_AT_MOST = 10_000;

/**
 * One conversation's messages until the server shows them, kept for the page's life. It sends them in order whenever
 * a sender is connected; a lost answer is sent again with the same request ID, and a refusal goes back to the composer.
 */
export function createOutbox(
  timing: {
    retryDelay?: (attempt: number) => number;
    shownAtMost?: number;
  } = {},
) {
  const delay = timing.retryDelay ?? retryDelay;
  const shownAtMost = timing.shownAtMost ?? SHOWN_AT_MOST;
  const [messages, setMessages] = createSignal<readonly Outgoing[]>([], {
    ownedWrite: true,
  });
  // Signal reads lag writes until the next flush: the runner works on this copy.
  let list: readonly Outgoing[] = [];
  const set = (next: readonly Outgoing[]) => {
    list = next;
    setMessages(next);
  };
  let sender: Sender | undefined;
  let running = false;
  let inFlight: string | undefined;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const remove = (id: string) => set(list.filter((m) => m.id !== id));
  async function run() {
    if (running) return;
    running = true;
    clearTimeout(timer);
    try {
      for (;;) {
        const current = sender;
        const next = list.find((m) => !m.sent);
        if (!current || !next) return;
        inFlight = next.id;
        try {
          const sent = await current.send(next);
          attempt = 0;
          set(list.map((m) => (m.id === next.id ? { ...m, sent } : m)));
          setTimeout(() => remove(next.id), shownAtMost);
        } catch (error) {
          if (refused(error) || attempt + 1 >= GIVE_UP) {
            attempt = 0;
            remove(next.id);
            current.restore(next, error);
            continue;
          }
          timer = setTimeout(() => void run(), delay(attempt++));
          return;
        } finally {
          inFlight = undefined;
        }
      }
    } finally {
      running = false;
    }
  }

  return {
    messages,
    add(message: Outgoing) {
      set([...list, message]);
      queueMicrotask(() => void run());
    },
    /** Takes back what isn't sent (Stop restores it), but not the one in flight: the server may have it. */
    takeUnsent() {
      const taken = (m: Outgoing) => !m.sent && m.id !== inFlight;
      const unsent = list.filter(taken);
      if (unsent.length) set(list.filter((m) => !taken(m)));
      return unsent;
    },
    /** How to send now, or `undefined` while sending can't work. */
    connect(next: Sender | undefined) {
      sender = next;
      if (next) {
        attempt = 0;
        // Out of the caller's effect: sending reads the conversation's reference.
        queueMicrotask(() => void run());
      }
    },
  };
}

export type Outbox = ReturnType<typeof createOutbox>;
