import {
  ConversationArtifacts,
  type ArtifactSummary,
  type ArtifactVersion,
} from "@plugins/artifacts/contract";
import { contract, createLive } from "@/lib/chord/primitives";
import { context, owner, ready, type Chord } from "./chord";

export type Artifacts = {
  /** Every artifact, deleted ones included, newest first. */
  list: () => readonly ArtifactSummary[] | undefined;
  read(id: string, version: number): Promise<ArtifactVersion>;
};

export type ArtifactsData = {
  /** Conversation `id()`'s artifacts while it is defined. Call it in a component. */
  useArtifacts(id: () => string | undefined): Artifacts;
};

/** The frame route for one HTML version: the backend serves it sandboxed, with an opaque origin. */
export const frameUrl = (conversation: string, id: string, version: number) =>
  `/artifact-frame?${new URLSearchParams({ conversation, id, version: String(version) })}`;

export function chordArtifacts(chord: Chord): ArtifactsData {
  return {
    useArtifacts(id) {
      const held = contract(chord, ConversationArtifacts, () => {
        const value = id();
        return value ? { conversation: value } : undefined;
      });
      return {
        list: createLive(() => {
          const ref = held.ref();
          return ref && owner(ref).artifacts;
        }),
        read: async (artifact, version) =>
          owner(await ready(held.ref)).read(
            { id: artifact, version },
            context(),
          ),
      };
    },
  };
}
