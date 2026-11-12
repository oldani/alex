import type { ResourceSource } from "@alex/protocol";
import { Resources } from "../../../../backend/plugins/resources/contract";
import { Projects } from "../../../../backend/plugins/projects/contract";
import { withContract } from "@/lib/chord";
import {
  BACKGROUND_CONTEXT,
  withAbortSignal,
} from "@earendil-works/chord/context";
/** Conversation-scoped completion resumes with worker contracts in phase 3. */
export function searchFiles(
  source: ResourceSource,
  query: string,
  signal: AbortSignal,
) {
  if (!("projectId" in source) || !source.projectId) return null;
  const id = source.projectId;
  return withContract(Projects, {}, (ref) =>
    ref.files({ id, query }, withAbortSignal(signal, BACKGROUND_CONTEXT)),
  );
}
export function getResources(source: ResourceSource, signal: AbortSignal) {
  if ("conversationId" in source)
    return Promise.reject(
      new Error("Conversation resources return in phase 3"),
    );
  const params =
    "projectId" in source && source.projectId
      ? { projectId: source.projectId }
      : {};
  return withContract(Resources, {}, (ref) =>
    ref.list(params, withAbortSignal(signal, BACKGROUND_CONTEXT)),
  );
}
