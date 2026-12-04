// Adapted from apps/web/src/features/voice/use-hands-free.ts and hands-free-provider.tsx.
import { createEffect, createSignal, onCleanup } from "solid-js";
import type { Mode, State } from "./machine";
import { HandsFreeSession } from "./session";

const MODE_KEY = "alex.voice.mode";

function savedMode(): Mode {
  try {
    return localStorage.getItem(MODE_KEY) === "push" ? "push" : "wake";
  } catch {
    return "wake"; // Storage can be unavailable in private mode.
  }
}

/** Where hands-free runs: a conversation, or the draft by the ID its conversation will have. */
export type VoicePlace = {
  key: string;
  /** The conversation's ID once it exists: the page holds `Voice` there while hands-free is on. */
  conversation: string | undefined;
  /** A run goes on, or is about to. */
  working(): boolean;
  /** The current branch's newest final answer. */
  answer(): { key: string; text: string } | undefined;
  /** The last run failed. */
  failed(): boolean;
  /** "" when a message can go now. */
  disabledReason(): string;
  send(text: string): void;
  stop(): void;
};

type Snapshot = { state: State; level: number };

/**
 * One microphone session at a time, for the place on screen. A session the draft started goes on in the
 * conversation it starts, which has the draft's ID; any other change of place turns it off.
 */
export function createHandsFree(options: {
  place: () => VoicePlace | undefined;
  /** Whether the draft is starting conversation `key`. */
  starting: (key: string) => boolean;
  /** Holds `Voice` for the conversation while it's defined; true once its worker has the hands-free prompt. */
  usePrompt: (conversation: () => string | undefined) => () => boolean;
  /** Tests replace the microphone and the socket. */
  newSession?: (
    ...args: ConstructorParameters<typeof HandsFreeSession>
  ) => HandsFreeSession;
}) {
  const newSession =
    options.newSession ?? ((...args) => new HandsFreeSession(...args));
  /** The latest session, for handlers: signal reads lag writes. */
  let current: { session: HandsFreeSession; key: string } | undefined;
  const [session, setSession] = createSignal<typeof current>(undefined, {
    ownedWrite: true,
  });
  const [snapshot, setSnapshot] = createSignal<Snapshot | undefined>(
    undefined,
    { ownedWrite: true },
  );
  const [mode, setMode] = createSignal(savedMode(), { ownedWrite: true });

  const promptReady = options.usePrompt(() => {
    const phase = snapshot()?.state.phase;
    return session() && phase?.kind !== "failed"
      ? options.place()?.conversation
      : undefined;
  });

  function off() {
    const ending = current;
    if (!ending) return;
    current = undefined;
    ending.session.dispose();
    setSession(undefined);
    setSnapshot(undefined);
  }

  function readRun(place: VoicePlace) {
    const answer = place.answer();
    return {
      type: "run",
      running: place.working(),
      failed: place.failed(),
      ...(answer ? { answer } : {}),
    } as const;
  }

  function start() {
    off();
    const place = options.place();
    if (!place || document.hidden) return;
    const { running, answer } = readRun(place);
    const started: { session: HandsFreeSession; key: string } = {
      key: place.key,
      session: newSession(
        mode(),
        running,
        answer?.key,
        {
          // Read at each use: the place changes as the draft becomes a conversation.
          send: (text) => options.place()?.send(text),
          stop: () => options.place()?.stop(),
          blocked: () => {
            const now = options.place();
            return (
              !now ||
              !!now.disabledReason() ||
              (now.conversation !== undefined && !promptReady())
            );
          },
        },
        () => {
          if (current === started) off();
        },
      ),
    };
    current = started;
    started.session.subscribe(() => {
      if (current === started) setSnapshot(started.session.getSnapshot());
    });
    setSession(started);
    setSnapshot(started.session.getSnapshot());
    void started.session.start();
  }

  // Another place, or none, turns hands-free off; the conversation the draft is starting keeps it.
  createEffect(
    () => {
      const on = session();
      return !on || options.place()?.key === on.key || options.starting(on.key);
    },
    (keep) => {
      if (!keep) off();
    },
  );
  // Each run's start and end: the end speaks the answer.
  createEffect(
    () => {
      const place = options.place();
      return place ? readRun(place) : undefined;
    },
    (run) => {
      if (run) current?.session.dispatch(run);
    },
  );
  // The microphone stops with the page out of sight.
  const hidden = () => {
    if (document.hidden) off();
  };
  document.addEventListener("visibilitychange", hidden);
  window.addEventListener("pagehide", off);
  onCleanup(() => {
    document.removeEventListener("visibilitychange", hidden);
    window.removeEventListener("pagehide", off);
    off();
  });

  return {
    on: () => session() !== undefined,
    phase: () => snapshot()?.state.phase,
    mode,
    talking: () => snapshot()?.state.talking ?? false,
    level: () => snapshot()?.level ?? 0,
    unsent: () => snapshot()?.state.unsent ?? "",
    setMode(next: Mode) {
      try {
        localStorage.setItem(MODE_KEY, next);
      } catch {
        /* Keep the choice for this page's life. */
      }
      setMode(next);
      current?.session.dispatch({ type: "mode", mode: next });
    },
    talk: (on: boolean) => current?.session.dispatch({ type: "talk", on }),
    toggle: () => (current ? off() : start()),
    off,
    retry: start,
    cancel: () => current?.session.dispatch({ type: "cancel" }),
    stopSpeaking: () => current?.session.dispatch({ type: "stop_speaking" }),
  };
}

export type HandsFree = ReturnType<typeof createHandsFree>;
