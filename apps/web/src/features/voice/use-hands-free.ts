import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useState,
  useSyncExternalStore,
} from "react";
import { useRefState } from "@earendil-works/chord/react";
import { Voice } from "@plugins/voice/contract";
import type { SendMode } from "@/features/conversations/commands";
import { failure, toItems } from "@/features/conversations/selectors";
import type { ActiveConversation } from "@/features/conversations/use-active-conversation";
import { useReplicaState } from "@/features/conversations/use-conversation";
import { useOptionalHold } from "@/lib/chord";
import type { Mode } from "./machine";
import { HandsFreeSession } from "./session";

const empty = () => undefined;
const unsubscribe = () => () => {};
const modeKey = "alex.voice.mode";

function savedMode(): Mode {
  try {
    return localStorage.getItem(modeKey) === "push" ? "push" : "wake";
  } catch {
    return "wake"; // Storage can be unavailable in private mode.
  }
}

type VoiceConversation = Pick<
  ActiveConversation,
  "id" | "running" | "starting" | "error" | "replica" | "stop"
>;

function readRun(active: VoiceConversation) {
  const transcript = active.replica?.getSnapshot().transcript;
  const answer = toItems(transcript)
    .reverse()
    .find((item) => item.kind === "assistantText" && item.answer);
  return {
    type: "run",
    running: active.running,
    failed: Boolean(failure(transcript?.docs["pi.live"])),
    ...(answer?.kind === "assistantText" && {
      answer: { key: answer.key, text: answer.text },
    }),
  } as const;
}

export function useHandsFree({
  active,
  send,
  disabledReason,
}: {
  active: VoiceConversation;
  send: (text: string, mode: SendMode) => Promise<boolean>;
  disabledReason: string;
}) {
  const [session, setSession] = useState<HandsFreeSession | null>(null);
  const [mode, setMode] = useState(savedMode);
  const snapshot = useSyncExternalStore(
    session?.subscribe ?? unsubscribe,
    session?.getSnapshot ?? empty,
  );
  const phase = snapshot?.state.phase;
  const hold = useOptionalHold(
    Voice,
    session && phase?.kind !== "failed" && active.id
      ? { conversation: active.id }
      : undefined,
  );
  const promptReady = useRefState(hold)?.kind === "live";
  const stop = active.stop;
  useLayoutEffect(() => {
    session?.setActions({
      send,
      stop,
      blocked: Boolean(
        disabledReason || (active.id && (!promptReady || active.starting)),
      ),
    });
  }, [
    session,
    send,
    stop,
    disabledReason,
    promptReady,
    active.id,
    active.starting,
  ]);
  const hasTranscript = useReplicaState(
    session ? active.replica : undefined,
    (s) => Boolean(s.transcript),
  );
  // The first turn is in flight while its conversation is being created and its transcript is opening.
  const running =
    active.running ||
    active.starting ||
    Boolean(
      active.id && phase?.kind === "working" && !hasTranscript && !active.error,
    );
  const runChanged = useEffectEvent((running: boolean) => {
    session?.dispatch(
      running && !active.running
        ? { type: "run", running, failed: false }
        : { ...readRun(active), running },
    );
  });
  useEffect(() => {
    if (session) runChanged(running);
  }, [session, running]);

  useEffect(() => {
    if (!session) return;
    const off = () => {
      session.dispose();
      setSession((current) => (current === session ? null : current));
    };
    const hidden = () => {
      if (document.hidden) off();
    };
    document.addEventListener("visibilitychange", hidden);
    window.addEventListener("pagehide", off);
    hidden();
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      window.removeEventListener("pagehide", off);
      session.dispose();
    };
  }, [session]);

  function off() {
    session?.dispose();
    setSession(null);
  }
  function start() {
    if (document.hidden) return;
    session?.dispose();
    const { running, answer } = readRun(active);
    const next = new HandsFreeSession(mode, running, answer?.key, () => {
      setSession((current) => (current === next ? null : current));
    });
    setSession(next);
    void next.start();
  }

  function choose(next: Mode) {
    try {
      localStorage.setItem(modeKey, next);
    } catch {
      /* Keep the choice for this session. */
    }
    setMode(next);
    session?.dispatch({ type: "mode", mode: next });
  }

  return {
    on: Boolean(session),
    phase,
    mode,
    talking: snapshot?.state.talking ?? false,
    setMode: choose,
    talk: (on: boolean) => session?.dispatch({ type: "talk", on }),
    level: snapshot?.level ?? 0,
    unsent: snapshot?.state.unsent ?? "",
    toggle: session ? off : start,
    off,
    retry: start,
    cancel: () => session?.dispatch({ type: "cancel" }),
    stopSpeaking: () => session?.dispatch({ type: "stop_speaking" }),
  };
}
