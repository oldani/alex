import { createContext, useContext, type ReactNode } from "react";
import { useHandsFree } from "./use-hands-free";

const HandsFree = createContext<ReturnType<typeof useHandsFree> | null>(null);

type Props = Parameters<typeof useHandsFree>[0] & { children: ReactNode };

/** The draft and the conversation it starts share one microphone session. */
export function HandsFreeProvider({
  draftId,
  unavailable,
  ...options
}: Props & { draftId: string; unavailable: boolean }) {
  return (
    <VoiceSession
      key={unavailable ? "unavailable" : (options.active.id ?? draftId)}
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
