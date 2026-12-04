// Adapted from apps/web/src/features/voice/session.ts.
import { startCapture } from "./capture";
import {
  type Event,
  initialState,
  type Mode,
  type State,
  step,
} from "./machine";
import { Player } from "./player";
import { VoiceSocket } from "./socket";

type AudioEvents = {
  frame(pcm: ArrayBuffer): void;
  level(rms: number): void;
  playing(on: boolean): void;
  played(): void;
};
type Audio = {
  ready: Promise<unknown>;
  player: Pick<Player, "play" | "push" | "finish" | "stop" | "tone">;
  close(): void;
};
type SocketEvents = ConstructorParameters<typeof VoiceSocket>[0];
/** What the session does to the place it runs in, read at each use. */
export type Actions = {
  send(text: string): void;
  stop(): void;
  /** Sending can't happen now: a pending utterance is kept and Alex says so. */
  blocked(): boolean;
};
export type VoiceIO = {
  audio(events: AudioEvents, signal: AbortSignal): Audio;
  socket(events: SocketEvents): Pick<VoiceSocket, "send" | "audio" | "stop">;
  wakeLock(): PromiseLike<Pick<WakeLockSentinel, "release">> | undefined;
  nextId(): string;
};
const browser: VoiceIO = {
  audio(events, signal) {
    if (!window.isSecureContext)
      throw new Error("Hands-free needs microphone access over HTTPS.");
    const context = new AudioContext();
    return {
      ready: Promise.all([
        context.resume(),
        startCapture(context, events.frame, events.level, signal),
      ]),
      player: new Player(context, events.playing, events.played),
      close: () => {
        void context.close().catch(() => {});
      },
    };
  },
  socket: (events) => new VoiceSocket(events),
  wakeLock: () => navigator.wakeLock?.request("screen"),
  nextId: () => crypto.randomUUID(),
};

export class HandsFreeSession {
  #snapshot: { state: State; level: number };
  #listeners = new Set<() => void>();
  #lifetime = new AbortController();
  #audio: Audio | undefined;
  #socket: ReturnType<VoiceIO["socket"]> | undefined;
  #lock: Pick<WakeLockSentinel, "release"> | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    mode: Mode,
    running: boolean,
    answerKey: string | undefined,
    private readonly actions: Actions,
    private readonly takenOver: () => void,
    private readonly io = browser,
  ) {
    this.#snapshot = {
      state: initialState(mode, running, answerKey),
      level: 0,
    };
  }

  getSnapshot = () => this.#snapshot;
  subscribe = (listener: () => void) => {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  };

  async start() {
    const signal = this.#lifetime.signal;
    if (signal.aborted || this.#audio) return;
    try {
      const audio = this.io.audio(
        {
          frame: (pcm) => {
            const { phase, mode, talking } = this.#snapshot.state;
            if (phase.kind === "preparing") return;
            // Between presses, push-to-talk sends silence so the helper's VAD still ends the utterance.
            this.#socket?.audio(
              mode === "push" && !talking
                ? new ArrayBuffer(pcm.byteLength)
                : pcm,
            );
          },
          level: (level) => {
            if (!signal.aborted && level !== this.#snapshot.level)
              this.#publish(this.#snapshot.state, level);
          },
          playing: (on) => this.#socket?.send({ type: "playing", on }),
          played: () => this.dispatch({ type: "played" }),
        },
        signal,
      );
      this.#audio = audio;
      void Promise.resolve(this.io.wakeLock())
        .then((lock) => {
          if (signal.aborted) return lock?.release();
          this.#lock = lock;
        })
        .catch(() => {});
      await audio.ready;
      if (signal.aborted) return;
      this.#socket = this.io.socket({
        frame: (frame) => {
          if (signal.aborted) return;
          if (frame.type === "taken_over") {
            this.dispose();
            this.takenOver();
          } else if (frame.type === "spoken") audio.player.finish(frame.id);
          else this.dispatch({ type: "server", frame });
        },
        audio: (frame) => {
          if (!signal.aborted) audio.player.push(frame);
        },
        reconnecting: () => this.dispatch({ type: "connecting" }),
      });
    } catch (error) {
      const message =
        error instanceof Error && error.name === "NotAllowedError"
          ? "Microphone access was denied. Allow it in your browser and try again."
          : error instanceof Error
            ? error.message
            : "Couldn't start hands-free mode.";
      this.dispatch({
        type: "server",
        frame: { type: "failed", reason: "helper", message },
      });
    }
  }

  dispose() {
    if (this.#lifetime.signal.aborted) return;
    clearTimeout(this.#timer);
    this.#lifetime.abort();
    this.#socket?.stop();
    this.#socket = undefined;
    if (this.#lock) void this.#lock.release().catch(() => {});
    this.#audio?.player.stop();
    this.#audio?.close();
  }

  dispatch(event: Event) {
    if (this.#lifetime.signal.aborted) return;
    const previous = this.#snapshot.state;
    const { state, effects } = step(
      previous,
      event,
      performance.now(),
      this.io.nextId,
    );
    if (previous === state) return;
    this.#publish(
      state,
      state.phase.kind === "failed" ? 0 : this.#snapshot.level,
    );
    if (state.phase !== previous.phase) this.#schedule(state.phase);
    for (const effect of effects) {
      const player = this.#audio?.player;
      switch (effect.type) {
        case "send":
          this.actions.send(effect.text);
          break;
        case "stop_run":
          this.actions.stop();
          break;
        case "speak":
          player?.play(effect.id);
          this.#socket?.send(effect);
          break;
        case "silence":
          player?.stop();
          this.#socket?.send(effect);
          break;
        case "tone":
          player?.tone(effect.tone);
          break;
      }
    }
    if (state.phase.kind === "failed") this.dispose();
  }

  #publish(state: State, level: number) {
    this.#snapshot = { state, level };
    for (const listener of this.#listeners) listener();
  }

  #schedule(phase: State["phase"]) {
    clearTimeout(this.#timer);
    if (phase.kind === "hearing" && !phase.voicing) {
      this.#timer = setTimeout(
        () => this.dispatch({ type: "no_transcript" }),
        4000,
      );
    } else if (phase.kind === "pending") {
      const tick = () => {
        const remaining = phase.deadline - performance.now();
        if (remaining > 0) this.#timer = setTimeout(tick, Math.ceil(remaining));
        else
          this.dispatch({
            type: "tick",
            blocked: this.actions.blocked(),
          });
      };
      tick();
    }
  }
}
