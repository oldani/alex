import type { FileSuggestion } from "@plugins/projects/contract";
import { Projects } from "@plugins/projects/contract";
import {
  ConversationResources,
  Resources,
  type ResourceSummary,
} from "@plugins/resources/contract";
import { call } from "@/lib/chord/primitives";
import { context, owner, type Chord } from "./chord";

/** Where context files, skills, templates and `@` files come from: a conversation, or a draft's project. */
export type ResourceSource = { conversation: string } | { project?: string };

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
          (ref) => owner(ref).list({}, context(signal)),
        );
      return call(chord.host, Resources, {}, (ref) =>
        owner(ref).list(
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
    ): Promise<{ items: FileSuggestion[]; truncated: boolean }> | null {
      if ("conversation" in source)
        return call(
          chord.host,
          ConversationResources,
          { conversation: source.conversation },
          (ref) => owner(ref).files({ query }, context(signal)),
        );
      const id = source.project;
      if (!id) return null;
      return call(chord.host, Projects, {}, (ref) =>
        owner(ref).files({ id, query }, context(signal)),
      );
    },
  };
}
