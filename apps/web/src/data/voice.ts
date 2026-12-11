import type { ConversationId } from "@alex/app/v1";
import { Voice } from "@plugins/voice/contract";
import { contract } from "@/lib/chord/primitives";
import type { Chord } from "./chord";

export type VoiceData = ReturnType<typeof chordVoice>;

export function chordVoice(chord: Chord) {
  return {
    /**
     * Holds `Voice` for `conversation` while it's defined, for the caller's lifetime: its worker adds the hands-free
     * prompt section. Reads true once the hold is live.
     */
    usePrompt(conversation: () => ConversationId | undefined) {
      const held = contract(chord, Voice, () => {
        const id = conversation();
        return id === undefined ? undefined : { conversation: id };
      });
      return () => held.state()?.kind === "live";
    },
  };
}
