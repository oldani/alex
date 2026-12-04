import { createSignal } from "solid-js";
import { refusedBy } from "@/lib/errors";

/** Codes that refuse a message for good: sending it again can't help. */
const REFUSING = new Set([
  "model_unavailable",
  "conversation_deleted",
  "worktree_removed",
]);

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

export type OutboxState = {
  /** In order: sent ones stay until the transcript shows them, or they expire. */
  readonly messages: readonly Outgoing[];
  readonly connected: boolean;
  /** Sending one message at a time, or waiting to try the first unsent one again. */
  readonly phase:
    | { readonly kind: "idle" }
    | { readonly kind: "sending"; readonly id: string }
    | { readonly kind: "waiting" };
  /** The failed tries of message `id`, since the last answer or connection. */
  readonly failures:
    | { readonly id: string; readonly count: number }
    | undefined;
};

export type OutboxEvent =
  | { type: "add"; message: Outgoing }
  | { type: "connected" }
  | { type: "disconnected" }
  /** The message being sent was accepted. */
  | { type: "answered"; sent: { submissionId: string } }
  /** Sending it failed. `refused`: the server said no for good; anything else may be a lost answer. */
  | { type: "failed"; error: unknown; refused: boolean }
  /** The retry timer fired. */
  | { type: "retry" }
  | { type: "expire"; id: string }
  /** Stop takes back what isn't sent, but not the one in flight: the server may have it. */
  | { type: "take-unsent" };

/** What the driver does after a step. */
export type OutboxEffect =
  | { kind: "send"; message: Outgoing }
  /** Arm the retry timer for try `attempt`. */
  | { kind: "wait"; attempt: number }
  | { kind: "cancel-wait" }
  | { kind: "restore"; message: Outgoing; error: unknown }
  | { kind: "expire-after"; id: string }
  | { kind: "taken"; messages: readonly Outgoing[] };

export const initialOutbox: OutboxState = {
  messages: [],
  connected: false,
  phase: { kind: "idle" },
  failures: undefined,
};

const idle = { kind: "idle" } as const;

/** Sends the first unsent message, if nothing else is going out and the conversation is connected. */
function pump(state: OutboxState, effects: OutboxEffect[]): OutboxState {
  if (!state.connected || state.phase.kind !== "idle") return state;
  const next = state.messages.find((m) => !m.sent);
  if (!next) return state;
  effects.push({ kind: "send", message: next });
  return { ...state, phase: { kind: "sending", id: next.id } };
}

/**
 * One conversation's outbox as a pure state machine: the driver feeds it what the page and the server do, and runs its
 * effects. Messages go out in order, one at a time, whenever the conversation is connected; a lost answer is sent again
 * with the same request ID after a growing wait, and a refusal, or GIVE_UP failed tries, goes back to the composer.
 */
export function step(
  state: OutboxState,
  event: OutboxEvent,
): { state: OutboxState; effects: OutboxEffect[] } {
  const effects: OutboxEffect[] = [];
  const done = (next: OutboxState) => ({ state: pump(next, effects), effects });
  const sending = state.phase.kind === "sending" ? state.phase.id : undefined;
  switch (event.type) {
    case "add":
      return done({ ...state, messages: [...state.messages, event.message] });
    case "connected":
      if (state.phase.kind === "waiting") effects.push({ kind: "cancel-wait" });
      return done({
        ...state,
        connected: true,
        failures: undefined,
        phase: state.phase.kind === "waiting" ? idle : state.phase,
      });
    case "disconnected":
      return { state: { ...state, connected: false }, effects };
    case "answered": {
      if (!sending) return { state, effects };
      effects.push({ kind: "expire-after", id: sending });
      return done({
        ...state,
        messages: state.messages.map((m) =>
          m.id === sending ? { ...m, sent: event.sent } : m,
        ),
        phase: idle,
        failures: undefined,
      });
    }
    case "failed": {
      const message = state.messages.find((m) => m.id === sending);
      if (!message) return { state: { ...state, phase: idle }, effects };
      const before =
        state.failures?.id === message.id ? state.failures.count : 0;
      if (event.refused || before + 1 >= GIVE_UP) {
        effects.push({ kind: "restore", message, error: event.error });
        return done({
          ...state,
          messages: state.messages.filter((m) => m.id !== message.id),
          phase: idle,
          failures: undefined,
        });
      }
      effects.push({ kind: "wait", attempt: before });
      return {
        state: {
          ...state,
          phase: { kind: "waiting" },
          failures: { id: message.id, count: before + 1 },
        },
        effects,
      };
    }
    case "retry":
      if (state.phase.kind !== "waiting") return { state, effects };
      return done({ ...state, phase: idle });
    case "expire":
      return {
        state: {
          ...state,
          messages: state.messages.filter(
            (m) => !(m.id === event.id && m.sent),
          ),
        },
        effects,
      };
    case "take-unsent": {
      const taken = (m: Outgoing) => !m.sent && m.id !== sending;
      effects.push({ kind: "taken", messages: state.messages.filter(taken) });
      return {
        state: { ...state, messages: state.messages.filter((m) => !taken(m)) },
        effects,
      };
    }
  }
}

/**
 * One conversation's messages until the server shows them, kept for the page's life: the driver of `step`. It runs
 * the sends (out of the caller's effect: sending reads the conversation's reference) and the timers, and hands a
 * refused message back to the sender that sent it.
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
  let state = initialOutbox;
  let sender: Sender | undefined;
  /** The sender the message in flight went out with: a refusal goes back there, even after a switch. */
  let sending: Sender | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function dispatch(event: OutboxEvent): readonly Outgoing[] {
    const next = step(state, event);
    state = next.state;
    setMessages(state.messages);
    let taken: readonly Outgoing[] = [];
    for (const effect of next.effects) {
      switch (effect.kind) {
        case "send": {
          const using = sender;
          const { message } = effect;
          if (!using) break;
          sending = using;
          queueMicrotask(() =>
            using.send(message).then(
              (sent) => dispatch({ type: "answered", sent }),
              (error: unknown) =>
                dispatch({
                  type: "failed",
                  error,
                  refused: refusedBy(error, REFUSING),
                }),
            ),
          );
          break;
        }
        case "wait":
          clearTimeout(timer);
          timer = setTimeout(
            () => dispatch({ type: "retry" }),
            delay(effect.attempt),
          );
          break;
        case "cancel-wait":
          clearTimeout(timer);
          break;
        case "restore":
          sending?.restore(effect.message, effect.error);
          break;
        case "expire-after":
          setTimeout(
            () => dispatch({ type: "expire", id: effect.id }),
            shownAtMost,
          );
          break;
        case "taken":
          taken = effect.messages;
          break;
      }
    }
    return taken;
  }

  return {
    messages,
    add: (message: Outgoing) => void dispatch({ type: "add", message }),
    /** Takes back what isn't sent (Stop restores it), but not the one in flight: the server may have it. */
    takeUnsent: () => dispatch({ type: "take-unsent" }),
    /** How to send now, or `undefined` while sending can't work. */
    connect(next: Sender | undefined) {
      sender = next;
      dispatch({ type: next ? "connected" : "disconnected" });
    },
  };
}

export type Outbox = ReturnType<typeof createOutbox>;
