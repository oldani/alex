import type { ConversationId } from "@alex/app/v1";
import { ConversationArtifacts } from "@plugins/artifacts/contract";
import { contract, createLive } from "@/lib/chord/primitives";
import { context, ready, type Chord } from "./chord";

/** The frame route for one HTML version: the backend serves it sandboxed, with an opaque origin. */
export const frameUrl = (
  conversation: ConversationId,
  id: string,
  version: number,
) =>
  `/artifact-frame?${new URLSearchParams({ conversation, id, version: String(version) })}`;

export type ArtifactsData = ReturnType<typeof chordArtifacts>;
export type Artifacts = ReturnType<ArtifactsData["useArtifacts"]>;

export function chordArtifacts(chord: Chord) {
  return {
    /** Conversation `id()`'s artifacts while it is defined. Call it in a component. */
    useArtifacts(id: () => ConversationId | undefined) {
      const held = contract(chord, ConversationArtifacts, () => {
        const value = id();
        return value ? { conversation: value } : undefined;
      });
      return {
        /** Every artifact, deleted ones included, newest first. */
        list: createLive(() => held.ref()?.artifacts),
        read: async (artifact: string, version: number) =>
          (await ready(held.ref)).read({ id: artifact, version }, context()),
      };
    },
  };
}
