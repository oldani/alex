import { createContext, useContext, type ReactNode } from "react";
import { useHandsFree } from "./use-hands-free";

const HandsFree = createContext<ReturnType<typeof useHandsFree> | null>(null);

type Props = Parameters<typeof useHandsFree>[0] & { children: ReactNode };

/**
 * One microphone session per conversation. A draft's session is keyed by `nextId`, the ID its conversation will
 * have, so the session the draft started continues in that conversation.
 */
export function HandsFreeProvider({
  nextId,
  unavailable,
  ...options
}: Props & { nextId: string; unavailable: boolean }) {
  return (
    <VoiceSession
      key={unavailable ? "unavailable" : (options.active.id ?? nextId)}
      {...options}
    />
  );
}

function VoiceSession({ children, ...options }: Props) {
  return (
    <HandsFree.Provider value={useHandsFree(options)}>
      {children}
    </HandsFree.Provider>
  );
}

export function useComposerVoice() {
  const voice = useContext(HandsFree);
  if (!voice) throw new Error("HandsFreeProvider is missing");
  return voice;
}
