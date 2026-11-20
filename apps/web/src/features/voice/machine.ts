import type { ServerFrame } from "@plugins/voice/contract";
import { DEFAULT_ANSWER, speechText } from "./speech-text";

export type Phase =
  | {
      kind: "preparing";
      stage: "build" | "download" | "compile" | "connecting";
      progress?: number;
    }
  | { kind: "listening" }
  | { kind: "hearing"; carry: string; voicing: boolean; awaiting: number }
  | { kind: "pending"; text: string; deadline: number }
  | { kind: "working" }
  | { kind: "speaking"; id: string }
  | { kind: "failed"; message: string };

export type State = {
  phase: Phase;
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
  | { type: "played" };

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

export function initialState(running: boolean, answerAtStart?: string): State {
  return {
    phase: { kind: "preparing", stage: "connecting" },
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
      { kind: "speaking", id },
      {
        patch,
        effects: [...effects, { type: "speak", id, text }],
      },
    );
  };
  const pending = (text: string) =>
    change(text ? { kind: "pending", text, deadline: now + 1500 } : idle());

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
          return change(
            {
              kind: "hearing",
              carry: phase.kind === "pending" ? phase.text : "",
              voicing: true,
              awaiting: 0,
            },
            { effects: phase.kind === "speaking" ? [silence] : [] },
          );
        case "speech_end":
          return phase.kind === "hearing"
            ? change({ ...phase, voicing: false, awaiting: phase.awaiting + 1 })
            : unchanged;
        case "transcript": {
          if (phase.kind === "failed" || phase.kind === "preparing")
            return unchanged;
          const text = frame.text.trim();
          if (!text) return unchanged;
          const command = text
            .replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, "")
            .toLowerCase();
          switch (command) {
            case "stop":
              return change(idle(), {
                patch: { stoppedByVoice: state.running, unsent: "" },
                effects: [{ type: "stop_run" }],
              });
            case "cancel":
              return change(idle(), { patch: { unsent: "" } });
            case "repeat":
              return state.lastSpoken
                ? speak(state.lastSpoken)
                : change(idle());
          }
          if (phase.kind !== "hearing") return pending(text);
          const appended = phase.carry ? `${phase.carry} ${text}` : text;
          // VAD may have heard the next phrase while recognition was still working on this one.
          if (phase.awaiting > 1 || (phase.awaiting === 1 && phase.voicing))
            return change({
              ...phase,
              carry: appended,
              awaiting: phase.awaiting - 1,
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
