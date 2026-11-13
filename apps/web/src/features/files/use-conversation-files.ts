import { useCallback } from "react";
import { useWatch } from "@earendil-works/chord/react";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import {
  ConversationFiles,
  type ChangesView,
  type Step,
  type FileChange,
} from "@plugins/files/contract";
import { useContract } from "@/lib/chord";
const emptyChanges: FileChange[] = [];
const emptySteps: Step[] = [];
export function useConversationFiles(id: string) {
  const { ref, error } = useContract(ConversationFiles, { conversation: id });
  const revision = useWatch(ref?.revision) ?? 0;
  const repo = useWatch(ref?.repo),
    changes = useWatch(ref?.changes),
    steps = useWatch(ref?.steps);
  const current = useCallback(() => {
    if (!ref) throw new Error("Files are still loading");
    return ref;
  }, [ref]);
  return {
    repo,
    revision,
    changes: changes ?? emptyChanges,
    steps: steps ?? emptySteps,
    loading: repo === undefined,
    error,
    files: useCallback(() => current().files({}, ctx), [current]),
    read: useCallback(
      (path: string) => current().read({ path }, ctx),
      [current],
    ),
    diff: useCallback(
      (path: string, view: ChangesView) => current().diff({ path, view }, ctx),
      [current],
    ),
    diffs: useCallback(
      (view: ChangesView) => current().diffs({ view }, ctx),
      [current],
    ),
    retry: () => ref?.retry(),
  };
}
export type ConversationFilesState = ReturnType<typeof useConversationFiles>;
