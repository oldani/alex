import type { FileSearchResult, ConversationId, ProjectId } from "@alex/app/v1";
import { Projects } from "@plugins/projects/contract";
import {
  ConversationResources,
  Resources,
  type ResourceSummary,
} from "@plugins/resources/contract";
import { call } from "@/lib/chord/primitives";
import { context, type Chord } from "./chord";

/** Where context files, skills, templates and `@` files come from: a conversation, or a draft's project. */
export type ResourceSource =
  | { conversation: ConversationId }
  | { project?: ProjectId };

export type ResourcesData = ReturnType<typeof chordResources>;

/** One-off calls: holding `ConversationResources` would keep the worker awake. */
export function chordResources(chord: Chord) {
  return {
    /** What the source loads, resolved when asked: edits to AGENTS.md or skills show on the next ask. */
    list(
      source: ResourceSource,
      signal?: AbortSignal,
    ): Promise<ResourceSummary> {
      if ("conversation" in source)
        return call(
          chord.host,
          ConversationResources,
          { conversation: source.conversation },
          (ref) => ref.list({}, context(signal)),
        );
      return call(chord.host, Resources, {}, (ref) =>
        ref.list(
          source.project ? { projectId: source.project } : {},
          context(signal),
        ),
      );
    },
    /** Files and folders matching `query`; `null` where there is no folder (a draft without a project). */
    files(
      source: ResourceSource,
      query: string,
      signal?: AbortSignal,
    ): Promise<FileSearchResult> | null {
      if ("conversation" in source)
        return call(
          chord.host,
          ConversationResources,
          { conversation: source.conversation },
          (ref) => ref.files({ query }, context(signal)),
        );
      const id = source.project;
      if (!id) return null;
      return call(chord.host, Projects, {}, (ref) =>
        ref.files({ id, query }, context(signal)),
      );
    },
  };
}
