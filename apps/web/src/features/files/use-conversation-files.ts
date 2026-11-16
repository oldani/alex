import { useCallback } from "react";
import { useWatch } from "@earendil-works/chord/react";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { ConversationFiles, type Change } from "@plugins/files/contract";
import { useContract } from "@/lib/chord";
const emptyChanges: Change[] = [];
/** The conversation folder's files and git changes; `watch` follows edits made outside tool rounds. */
export function useConversationFiles(id: string, watch: boolean) {
  const { ref, error } = useContract(ConversationFiles, {
    conversation: id,
    watch,
  });
  const revision = useWatch(ref?.revision) ?? 0;
  const repo = useWatch(ref?.repo),
    changes = useWatch(ref?.changes),
    truncated = useWatch(ref?.truncated) ?? false;
  const current = useCallback(() => {
    if (!ref) throw new Error("Files are still loading");
    return ref;
  }, [ref]);
  return {
    repo,
    revision,
    changes: changes ?? emptyChanges,
    truncated,
    loading: repo === undefined,
    error,
    // Async, so a call before the remote is ready rejects instead of throwing during render effects.
    files: useCallback(async () => current().files({}, ctx), [current]),
    read: useCallback(
      async (path: string) => current().read({ path }, ctx),
      [current],
    ),
    diff: useCallback(
      async (path: string, commit?: string) =>
        current().diff(commit ? { path, commit } : { path }, ctx),
      [current],
    ),
    log: useCallback(
      async (skip: number, limit: number) =>
        current().log({ skip, limit }, ctx),
      [current],
    ),
    commit: useCallback(
      async (hash: string) => current().commit({ hash }, ctx),
      [current],
    ),
    retry: () => ref?.retry(),
  };
}
export type ConversationFilesState = ReturnType<typeof useConversationFiles>;
