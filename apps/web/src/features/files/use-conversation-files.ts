import { useCallback } from "react";
import { useWatch } from "@earendil-works/chord/react";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { ConversationFiles, type FileChange } from "@plugins/files/contract";
import { useContract } from "@/lib/chord";
const emptyChanges: FileChange[] = [];
/** The conversation's files; `watch` keeps the worker following edits made outside tool rounds. */
export function useConversationFiles(id: string, watch: boolean) {
  const { ref, error } = useContract(ConversationFiles, {
    conversation: id,
    watch,
  });
  const revision = useWatch(ref?.revision) ?? 0;
  const repo = useWatch(ref?.repo),
    changes = useWatch(ref?.changes);
  const current = useCallback(() => {
    if (!ref) throw new Error("Files are still loading");
    return ref;
  }, [ref]);
  return {
    repo,
    revision,
    changes: changes ?? emptyChanges,
    loading: repo === undefined,
    error,
    files: useCallback(() => current().files({}, ctx), [current]),
    read: useCallback(
      (path: string) => current().read({ path }, ctx),
      [current],
    ),
    diff: useCallback(
      (path: string) => current().diff({ path }, ctx),
      [current],
    ),
    diffs: useCallback(() => current().diffs({}, ctx), [current]),
    retry: () => ref?.retry(),
  };
}
export type ConversationFilesState = ReturnType<typeof useConversationFiles>;
