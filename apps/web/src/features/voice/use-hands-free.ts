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
import { useOptionalHold } from "@/lib/chord";
import { HandsFreeSession } from "./session";

const empty = () => undefined;
const unsubscribe = () => () => {};

function readRun(active: ActiveConversation) {
  const transcript = active.replica?.getSnapshot().transcript;
  const answer = toItems(transcript)
    .reverse()
    .find((item) => item.kind === "assistantText" && item.answer);
  return {
    type: "run",
    running: active.running,
    failed: Boolean(failure(transcript?.docs["pi.live"])),
    ...(answer?.kind === "assistantText" && {
      answerKey: answer.key,
      answerText: answer.text,
    }),
  } as const;
}

export function useHandsFree({
  active,
  send,
  disabledReason,
}: {
  active: ActiveConversation;
  send: (text: string, mode: SendMode) => Promise<boolean>;
  disabledReason: string;
}) {
  const [session, setSession] = useState<HandsFreeSession | null>(null);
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
      blocked: Boolean(disabledReason || !promptReady),
    });
  }, [session, send, stop, disabledReason, promptReady]);
  const runChanged = useEffectEvent((running: boolean) => {
    session?.dispatch({ ...readRun(active), running });
  });
  useEffect(() => runChanged(active.running), [active.running]);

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
    if (!active.id || document.hidden) return;
    session?.dispose();
    const { running, answerKey } = readRun(active);
    const next = new HandsFreeSession(running, answerKey, () => {
      setSession((current) => (current === next ? null : current));
    });
    setSession(next);
    next.start();
  }

  return {
    on: Boolean(session),
    phase,
    level: snapshot?.level ?? 0,
    unsent: snapshot?.state.unsent ?? "",
    toggle: session ? off : start,
    off,
    retry: start,
    cancel: () => session?.dispatch({ type: "cancel" }),
    stopSpeaking: () => session?.dispatch({ type: "stop_speaking" }),
  };
}
