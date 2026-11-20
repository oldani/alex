import {
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useRefState } from "@earendil-works/chord/react";
import { Voice } from "@plugins/voice/contract";
import type { SendMode } from "@/features/conversations/commands";
import type { Transcript } from "@/features/conversations/schemas";
import { failure, toItems } from "@/features/conversations/selectors";
import type { ActiveConversation } from "@/features/conversations/use-active-conversation";
import { useReplicaState } from "@/features/conversations/use-conversation";
import { useOptionalHold } from "@/lib/chord";
import { startCapture } from "./capture";
import { type Event, initialState, step, type State } from "./machine";
import { Player } from "./player";
import { VoiceSocket } from "./socket";
import { DEFAULT_ANSWER, speechText } from "./speech-text";

function finalAnswer(transcript: Transcript | undefined) {
  for (const item of toItems(transcript).reverse()) {
    if (item.kind === "assistantText" && item.answer) return item;
  }
  return undefined;
}

type LiveSession = {
  timer?: ReturnType<typeof setTimeout>;
  dispose(): void;
  state: State;
  answerAtStart: string | undefined;
  dispatch(event: Event): void;
};

export function useHandsFree({
  active,
  send,
  disabledReason,
}: {
  active: ActiveConversation;
  send: (text: string, mode: SendMode) => Promise<boolean>;
  disabledReason: string;
}) {
  const current = useRef<LiveSession>(null);
  const [state, setState] = useState<State | null>(null);
  const [level, setLevel] = useState(0);
  const on = state !== null;
  const hold = useOptionalHold(
    Voice,
    on && state.phase.kind !== "failed" && active.id
      ? { conversation: active.id }
      : undefined,
  );
  const holdState = useRefState(hold);
  const props = useRef({
    send,
    disabledReason,
    stop: active.stop,
    promptReady: false,
  });
  useLayoutEffect(() => {
    props.current = {
      send,
      disabledReason,
      stop: active.stop,
      promptReady: holdState?.kind === "live",
    };
  }, [send, disabledReason, active.stop, holdState]);

  // Track the live transcript only while enabled, and only project it at a run boundary.
  const transcript = useReplicaState(active.replica, (s) =>
    on ? s.transcript : undefined,
  );
  const followRun = useEffectEvent((running: boolean) => {
    const session = current.current;
    if (!session || session.state.running === running) return;
    const answer = finalAnswer(
      transcript ?? active.replica?.getSnapshot().transcript,
    );
    if (running) {
      session.answerAtStart = answer?.key;
      session.dispatch({ type: "run", running: true });
      return;
    }
    const outcome =
      answer?.kind === "assistantText" && answer.key !== session.answerAtStart
        ? speechText(answer.text)
        : failure(transcript?.docs["pi.live"])
          ? "The run failed."
          : session.state.stoppedByVoice
            ? undefined
            : DEFAULT_ANSWER;
    session.dispatch({
      type: "run",
      running: false,
      ...(outcome ? { outcome } : {}),
    });
  });
  useEffect(() => followRun(active.running), [active.running]);

  const release = useCallback(() => {
    const session = current.current;
    current.current = null;
    session?.dispose();
  }, []);
  const off = useCallback(() => {
    release();
    setState(null);
    setLevel(0);
  }, [release]);
  useEffect(() => {
    const hidden = () => {
      if (document.hidden) off();
    };
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", off);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", off);
      release();
    };
  }, [off, release]);

  function start() {
    if (!active.id || document.hidden) return;
    release();
    setLevel(0);
    const controller = new AbortController();
    let context: AudioContext | undefined;
    let player: Player | undefined;
    let socket: VoiceSocket | undefined;
    let wakeLock: WakeLockSentinel | undefined;
    const session: LiveSession = {
      state: initialState(active.running),
      answerAtStart: finalAnswer(active.replica?.getSnapshot().transcript)?.key,
      dispose() {
        if (controller.signal.aborted) return;
        controller.abort();
        clearTimeout(session.timer);
        if (wakeLock) void wakeLock.release().catch(() => {});
        socket?.stop();
        player?.stop();
        if (context && context.state !== "closed")
          void context.close().catch(() => {});
      },
      dispatch(event) {
        if (current.current !== session || controller.signal.aborted) return;
        const previous = session.state;
        const { state: next, effects } = step(
          previous,
          event,
          performance.now(),
          crypto.randomUUID?.() ?? "",
        );
        if (previous === next) return;
        session.state = next;
        setState(next);
        if (previous.phase !== next.phase) {
          clearTimeout(session.timer);
          if (next.phase.kind === "pending") {
            const deadline = next.phase.deadline;
            function countDown() {
              const remaining = deadline - performance.now();
              if (remaining > 0)
                session.timer = setTimeout(countDown, Math.ceil(remaining));
              else
                session.dispatch({
                  type: "tick",
                  blocked: Boolean(
                    props.current.disabledReason || !props.current.promptReady,
                  ),
                });
            }
            countDown();
          }
          if (next.phase.kind === "hearing" && !next.phase.voicing)
            session.timer = setTimeout(
              () => session.dispatch({ type: "no_transcript" }),
              4_000,
            );
        }
        for (const effect of effects) {
          switch (effect.type) {
            case "send":
              void props.current.send(effect.text, "steer");
              break;
            case "stop_run":
              void props.current.stop();
              break;
            case "speak":
              player?.play(effect.id);
              socket?.send(effect);
              break;
            case "silence":
              player?.stop();
              socket?.send({ type: "silence" });
              break;
            case "tone":
              player?.tone(effect.tone);
              break;
          }
        }
        if (next.phase.kind === "failed") {
          session.dispose();
          setLevel(0);
        }
      },
    };
    current.current = session;
    setState(session.state);
    function fail(error: unknown) {
      const message =
        error instanceof Error && error.name === "NotAllowedError"
          ? "Microphone access was denied. Allow it in your browser and try again."
          : error instanceof Error
            ? error.message
            : "Couldn't start hands-free mode.";
      session.dispatch({
        type: "server",
        frame: { type: "failed", reason: "helper", message },
      });
    }
    try {
      if (!window.isSecureContext)
        throw new Error("Hands-free needs microphone access over HTTPS.");
      const audio = new AudioContext();
      context = audio;
      const resumed = audio.resume();
      player = new Player(
        audio,
        (playing) => socket?.send({ type: "playing", on: playing }),
        () => session.dispatch({ type: "played" }),
      );
      const capture = startCapture(
        audio,
        (pcm) => {
          const phase = session.state.phase.kind;
          if (phase !== "preparing" && phase !== "failed") socket?.audio(pcm);
        },
        setLevel,
        controller.signal,
      );
      void Promise.all([resumed, capture])
        .then(() => {
          if (controller.signal.aborted) return;
          socket = new VoiceSocket({
            frame(frame) {
              if (frame.type === "taken_over") return off();
              if (frame.type === "spoken") player?.finish(frame.id);
              else session.dispatch({ type: "server", frame });
            },
            audio: (pcm) => player?.push(pcm),
            reconnecting: () => session.dispatch({ type: "connecting" }),
          });
        })
        .catch(fail);
      void navigator.wakeLock
        ?.request("screen")
        .then((lock) => {
          if (controller.signal.aborted) return lock.release();
          wakeLock = lock;
        })
        .catch(() => {});
    } catch (error) {
      fail(error);
    }
  }

  return {
    on,
    phase: state?.phase,
    level,
    unsent: state?.unsent ?? "",
    toggle: () => (current.current ? off() : start()),
    off,
    retry: start,
    cancel: () => current.current?.dispatch({ type: "cancel" }),
    stopSpeaking: () => current.current?.dispatch({ type: "stop_speaking" }),
  };
}
