import type { ServerFrame } from "@plugins/voice/contract";
import { DEFAULT_ANSWER, speechText } from "./speech-text";

/**
 * `wake`: only turns that start with the wake word count, or the next turn after a tap on Talk.
 * `push`: only audio while the owner holds Talk.
 */
export type Mode = "wake" | "push";

// Spanish too: "Oye Álex", "Hola, Alex".
const WAKE_WORD =
  /^[\s\p{P}]*(?:(?:hey|ok|okay|oye|hola)[\s\p{P}]+)?(?:alex|álex|alix|aleks)(?![\p{L}\p{N}])[\s\p{P}]*/iu;

/** Whole-utterance commands, in English and Spanish. */
const COMMANDS = new Map<string, "stop" | "cancel" | "repeat">([
  ["stop", "stop"],
  ["para", "stop"],
  ["detente", "stop"],
  ["cancel", "cancel"],
  ["cancela", "cancel"],
  ["repeat", "repeat"],
  ["repite", "repeat"],
]);

/** The rest of an utterance addressed to Alex, or `undefined` when it isn't. */
export function afterWakeWord(text: string) {
  const match = WAKE_WORD.exec(text);
  return match ? text.slice(match[0].length).trim() : undefined;
}

export type Phase =
  | {
      kind: "preparing";
      stage: "build" | "download" | "compile" | "connecting";
      progress?: number;
    }
  | { kind: "listening" }
  | {
      kind: "hearing";
      carry: string;
      /** The live caption of the current utterance, without the wake word; "" until one arrives. */
      partial: string;
      voicing: boolean;
      awaiting: number;
      /** Whether this turn is for Alex: always in push mode, after the wake word in wake mode. */
      addressed: boolean;
    }
  | { kind: "pending"; text: string; deadline: number }
  | { kind: "working" }
  | { kind: "speaking"; id: string; text: string }
  | { kind: "failed"; message: string };

export type State = {
  phase: Phase;
  mode: Mode;
  /** Push mode: the owner is holding Talk. Wake mode: the next turn needs no wake word. */
  talking: boolean;
  running: boolean;
  answerAtStart: string | undefined;
  lastSpoken: string | null;
  stoppedByVoice: boolean;
  unsent: string;
};

export type Event =
  | { type: "server"; frame: ServerFrame }
  | { type: "connecting" }
  | { type: "tick"; blocked?: boolean }
  | { type: "no_transcript" }
  | { type: "cancel" }
  | { type: "stop_speaking" }
  | {
      type: "run";
      running: boolean;
      answer?: { key: string; text: string };
      failed: boolean;
    }
  | { type: "played" }
  | { type: "mode"; mode: Mode }
  | { type: "talk"; on: boolean };

type Effect =
  | { type: "send"; text: string }
  | { type: "stop_run" }
  | { type: "speak"; id: string; text: string }
  | { type: "silence" }
  | { type: "tone"; tone: "sent" | "done" };

type Transition = {
  patch?: Partial<Omit<State, "phase">>;
  effects?: Effect[];
};

export function initialState(
  mode: Mode,
  running: boolean,
  answerAtStart?: string,
): State {
  return {
    phase: { kind: "preparing", stage: "connecting" },
    mode,
    talking: false,
    running,
    answerAtStart,
    lastSpoken: null,
    stoppedByVoice: false,
    unsent: "",
  };
}

export function step(
  state: State,
  event: Event,
  now: number,
  nextId: () => string,
): { state: State; effects: Effect[] } {
  const { phase } = state;
  const idle = (running = state.running): Phase => ({
    kind: running ? "working" : "listening",
  });
  const change = (phase: Phase, { patch, effects = [] }: Transition = {}) => ({
    state: { ...state, ...patch, phase },
    effects,
  });
  const unchanged = { state, effects: [] };
  const silence = { type: "silence" } satisfies Effect;
  const done = { type: "tone", tone: "done" } satisfies Effect;
  const speak = (
    text: string,
    { patch = {}, effects = [] }: Transition = {},
  ) => {
    const id = nextId();
    return change(
      { kind: "speaking", id, text },
      {
        patch,
        effects: [...effects, { type: "speak", id, text }],
      },
    );
  };
  // A tap on Talk in wake mode covers one turn.
  const turnEnded = { talking: state.mode === "push" && state.talking };
  const pending = (text: string, effects: Effect[] = []) =>
    change(text ? { kind: "pending", text, deadline: now + 1500 } : idle(), {
      patch: turnEnded,
      effects,
    });

  switch (event.type) {
    case "connecting":
      return change(
        { kind: "preparing", stage: "connecting" },
        {
          patch: {
            unsent: phase.kind === "pending" ? phase.text : state.unsent,
          },
          effects: [silence],
        },
      );
    case "cancel":
      return change(phase.kind === "pending" ? idle() : phase, {
        patch: { unsent: "" },
      });
    case "stop_speaking":
      return phase.kind === "speaking"
        ? change(idle(), { effects: [silence] })
        : unchanged;
    case "played":
      return phase.kind === "speaking" ? change(idle()) : unchanged;
    case "mode":
      return state.mode === event.mode
        ? unchanged
        : change(phase, { patch: { mode: event.mode, talking: false } });
    case "talk":
      if (state.talking === event.on) return unchanged;
      if (event.on && phase.kind === "speaking")
        return change(idle(), { patch: { talking: true }, effects: [silence] });
      return change(
        event.on && phase.kind === "hearing"
          ? { ...phase, addressed: true }
          : phase,
        { patch: { talking: event.on } },
      );
    case "tick":
      if (phase.kind !== "pending" || now < phase.deadline) return unchanged;
      if (event.blocked)
        return speak("I can't send right now.", {
          patch: { unsent: phase.text },
        });
      return change(
        { kind: "working" },
        {
          patch: { unsent: "" },
          effects: [
            { type: "send", text: phase.text },
            { type: "tone", tone: "sent" },
          ],
        },
      );
    case "no_transcript":
      return phase.kind === "hearing" && !phase.voicing
        ? pending(phase.carry)
        : unchanged;
    case "run": {
      if (state.running === event.running) return unchanged;
      const { running, answer, failed } = event;
      const idlePhase = phase.kind === "listening" || phase.kind === "working";
      const nextPhase = idlePhase ? idle(running) : phase;
      const patch = {
        running,
        stoppedByVoice: false,
        answerAtStart: running ? answer?.key : undefined,
      };
      if (running || phase.kind === "failed")
        return change(nextPhase, { patch });
      if (idlePhase) {
        const outcome =
          answer && answer.key !== state.answerAtStart
            ? speechText(answer.text)
            : failed
              ? "The run failed."
              : state.stoppedByVoice
                ? undefined
                : DEFAULT_ANSWER;
        if (outcome)
          return speak(outcome, {
            patch: { ...patch, lastSpoken: outcome },
            effects: [done],
          });
      }
      return change(nextPhase, { patch, effects: [done] });
    }
    case "server": {
      const frame = event.frame;
      switch (frame.type) {
        case "preparing": {
          if (phase.kind !== "preparing") return unchanged;
          const { stage } = frame;
          const progress = "progress" in frame ? frame.progress : undefined;
          return change({
            kind: "preparing",
            stage,
            ...(progress === undefined ? {} : { progress }),
          });
        }
        case "ready":
          return phase.kind === "preparing" ? change(idle()) : unchanged;
        case "failed":
          return change(
            { kind: "failed", message: frame.message },
            { effects: [silence] },
          );
        case "speech_start":
          if (phase.kind === "failed" || phase.kind === "preparing")
            return unchanged;
          if (phase.kind === "hearing")
            return change({ ...phase, voicing: true });
          // Speech that may not be for Alex shouldn't cut off the answer; the wake word does.
          if (phase.kind === "speaking" && state.mode === "wake")
            return unchanged;
          return change(
            {
              kind: "hearing",
              carry: phase.kind === "pending" ? phase.text : "",
              partial: "",
              voicing: true,
              awaiting: 0,
              addressed:
                state.mode === "push" ||
                state.talking ||
                phase.kind === "pending",
            },
            { effects: phase.kind === "speaking" ? [silence] : [] },
          );
        case "partial": {
          const after = afterWakeWord(frame.text);
          if (phase.kind === "hearing")
            return change({
              ...phase,
              partial: after ?? frame.text,
              addressed: phase.addressed || after !== undefined,
            });
          // The name interrupts Alex as soon as it's heard, before the utterance ends.
          if (phase.kind === "speaking" && after !== undefined)
            return change(
              {
                kind: "hearing",
                carry: "",
                partial: after,
                voicing: true,
                awaiting: 0,
                addressed: true,
              },
              { effects: [silence] },
            );
          return unchanged;
        }
        case "speech_end":
          return phase.kind === "hearing"
            ? change({ ...phase, voicing: false, awaiting: phase.awaiting + 1 })
            : unchanged;
        case "transcript": {
          if (phase.kind === "failed" || phase.kind === "preparing")
            return unchanged;
          const heard = frame.text.trim();
          if (!heard) return unchanged;
          const hearing = phase.kind === "hearing" ? phase : undefined;
          // VAD may have heard the next phrase while recognition was still working on this one.
          const more = hearing
            ? hearing.awaiting > 1 ||
              (hearing.awaiting === 1 && hearing.voicing)
            : false;
          const awaiting = Math.max(0, (hearing?.awaiting ?? 0) - 1);
          const addressed =
            hearing?.addressed ??
            (state.mode === "push" ||
              state.talking ||
              phase.kind === "pending");
          const text = afterWakeWord(heard) ?? (addressed ? heard : undefined);
          if (text === undefined)
            return hearing
              ? change(more ? { ...hearing, partial: "", awaiting } : idle())
              : unchanged;
          const hush: Effect[] = phase.kind === "speaking" ? [silence] : [];
          if (!text)
            return change(
              {
                kind: "hearing",
                carry: "",
                partial: "",
                voicing: hearing?.voicing ?? false,
                awaiting,
                addressed: true,
              },
              { effects: hush },
            );
          const command = COMMANDS.get(
            text.replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, "").toLowerCase(),
          );
          switch (command) {
            case "stop":
              return change(idle(), {
                patch: {
                  stoppedByVoice: state.running,
                  unsent: "",
                  ...turnEnded,
                },
                effects: [...hush, { type: "stop_run" }],
              });
            case "cancel":
              return change(idle(), {
                patch: { unsent: "", ...turnEnded },
                effects: hush,
              });
            case "repeat":
              return state.lastSpoken
                ? speak(state.lastSpoken, { patch: turnEnded })
                : change(idle(), { patch: turnEnded, effects: hush });
          }
          if (!hearing) return pending(text, hush);
          const appended = hearing.carry ? `${hearing.carry} ${text}` : text;
          if (more)
            return change({
              ...hearing,
              carry: appended,
              partial: "",
              awaiting,
              addressed: true,
            });
          return pending(appended);
        }
        case "spoken":
        case "taken_over":
          return unchanged;
      }
    }
  }
}
