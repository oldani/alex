import type { ResourceSource } from "@plugins/resources/contract";
import { Resources, ConversationResources } from "@plugins/resources/contract";
import { Projects } from "@plugins/projects/contract";
import { withContract } from "@/lib/chord";
import {
  BACKGROUND_CONTEXT,
  withAbortSignal,
} from "@earendil-works/chord/context";
export function searchFiles(
  source: ResourceSource,
  query: string,
  signal: AbortSignal,
) {
  const ctx = withAbortSignal(signal, BACKGROUND_CONTEXT);
  if ("conversationId" in source)
    return withContract(
      ConversationResources,
      { conversation: source.conversationId },
      (ref) => ref.files({ query }, ctx),
    );
  const id = source.projectId;
  if (!id) return null;
  return withContract(Projects, {}, (ref) => ref.files({ id, query }, ctx));
}
export function getResources(source: ResourceSource, signal: AbortSignal) {
  const ctx = withAbortSignal(signal, BACKGROUND_CONTEXT);
  if ("conversationId" in source)
    return withContract(
      ConversationResources,
      { conversation: source.conversationId },
      (ref) => ref.list({}, ctx),
    );
  return withContract(Resources, {}, (ref) =>
    ref.list(source.projectId ? { projectId: source.projectId } : {}, ctx),
  );
}
