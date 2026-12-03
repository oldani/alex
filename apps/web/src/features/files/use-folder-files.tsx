import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from "react";
import { useRefState, useWatch } from "@earendil-works/chord/react";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import type { Reference } from "@earendil-works/chord";
import {
  ConversationFiles,
  ProjectFiles,
  type Stage,
  type WorkingChange,
} from "@plugins/files/contract";
import { useOptionalHold } from "@/lib/chord";
import { FilesCache, type Query } from "./files-cache";

type Ref = Reference<typeof ConversationFiles> | Reference<typeof ProjectFiles>;
/** Whose files: a conversation's own folder, or a project checkout a draft previews. */
export type Folder = { kind: "conversation" | "project"; id: string };
const emptyChanges: WorkingChange[] = [];
/** One budget for every folder's answers. */
const cache = new FilesCache();
/** Commits and anything read at one never change: their revision is fixed. */
const IMMUTABLE = 0;

function useFolderHold(folder: Folder | undefined, watch: boolean) {
  const conversation = useOptionalHold(
    ConversationFiles,
    folder?.kind === "conversation"
      ? { conversation: folder.id, watch }
      : undefined,
  );
  const project = useOptionalHold(
    ProjectFiles,
    folder?.kind === "project" ? { project: folder.id, watch } : undefined,
  );
  return conversation ?? project;
}

function useFilesData(folder: Folder | undefined, watching: boolean) {
  const ref = useFolderHold(folder, false);
  // A second hold watches while a files panel is open, so edits made outside tool rounds show up.
  useFolderHold(watching ? folder : undefined, true);
  // A conversation keeps its bare ID, so the open folders `PathTree` saved under it stay open.
  const keyPrefix =
    folder &&
    (folder.kind === "conversation" ? folder.id : `project:${folder.id}`);
  const conversation = folder?.kind === "conversation" ? folder.id : undefined;
  const state = useRefState(ref);
  const revision = useWatch(ref?.revision);
  const repo = useWatch(ref?.repo),
    changes = useWatch(ref?.changes),
    truncated = useWatch(ref?.truncated) ?? false,
    stagedCount = useWatch(ref?.staged) ?? 0;
  return useMemo(() => {
    const ready = Boolean(ref) && repo !== undefined && revision !== undefined;
    const query = <T,>(
      key: string,
      at: number,
      request: (r: Ref) => Promise<T>,
    ): Query<T> => ({
      key: `${keyPrefix}\0${key}`,
      revision: at,
      request: async () => {
        if (!ref) throw new Error("Files are still loading");
        return request(ref);
      },
    });
    const at = revision ?? -1;
    const act = async <T,>(call: (r: Ref) => Promise<T>) => {
      if (!ref) throw new Error("Files are still loading");
      return call(ref);
    };
    return {
      key: keyPrefix,
      /** The conversation whose folder this is; a project preview has none (and nothing to review). */
      conversation,
      ready,
      error:
        state?.kind === "failed"
          ? state.cause.error.message
          : state?.kind === "ended"
            ? state.error.message
            : "",
      retry: () => ref?.retry(),
      repo,
      changes: changes ?? emptyChanges,
      /** The changes as the last reply left them, before React renders them: an action's effect, read after it. */
      latestChanges: () => ref?.changes.value ?? emptyChanges,
      truncated,
      /** How many changes have a staged part, counting past the first 1,000 that `changes` lists. */
      stagedCount,
      queries: {
        files: () => query("files", at, (r) => r.files({}, ctx)),
        read: (path: string) =>
          query(`read:${path}`, at, (r) => r.read({ path }, ctx)),
        diff: (path: string, commit?: string, stage?: Stage) =>
          commit
            ? query(`diff@${commit}:${path}`, IMMUTABLE, (r) =>
                r.diff({ path, commit }, ctx),
              )
            : query(`diff:${stage ?? "head"}:${path}`, at, (r) =>
                r.diff({ path, ...(stage ? { stage } : {}) }, ctx),
              ),
        log: (skip: number, limit: number) =>
          query(`log:${skip}:${limit}`, at, (r) => r.log({ skip, limit }, ctx)),
        commit: (hash: string) =>
          query(`commit:${hash}`, IMMUTABLE, (r) => r.commit({ hash }, ctx)),
      },
      /** The owner's actions on the folder. Each resolves after the folder's state shows its effect. */
      actions: {
        remove: (path: string) => act((r) => r.remove({ path }, ctx)),
        stage: (paths: readonly string[]) =>
          act((r) => r.stage({ paths: [...paths] }, ctx)),
        unstage: (paths: readonly string[]) =>
          act((r) => r.unstage({ paths: [...paths] }, ctx)),
        discard: (paths: readonly string[]) =>
          act((r) => r.discard({ paths: [...paths] }, ctx)),
        commit: (message: string, all: boolean) =>
          act((r) => r.createCommit({ message, ...(all ? { all } : {}) }, ctx)),
        /** Reads the folder's git state again, for changes made outside Alex. */
        refresh: () => act((r) => r.refresh({}, ctx)),
      },
      /** Starts loading what a tap opens, together with its navigation step. */
      prefetch<T>(query: Query<T>) {
        if (ready) cache.load(query);
      },
    };
  }, [
    keyPrefix,
    conversation,
    ref,
    state,
    repo,
    revision,
    changes,
    truncated,
    stagedCount,
  ]);
}
export type FolderFilesState = ReturnType<typeof useFilesData>;

const Files = createContext<FolderFilesState | null>(null);
/** One hold of the folder's files for the header and the panel, so opening the panel waits for nothing. */
export function FolderFilesProvider({
  folder,
  watching,
  children,
}: {
  folder: Folder | undefined;
  watching: boolean;
  children: ReactNode;
}) {
  return (
    <Files.Provider value={useFilesData(folder, watching)}>
      {children}
    </Files.Provider>
  );
}
export function useFolderFiles() {
  const value = useContext(Files);
  if (!value) throw new Error("FolderFilesProvider is missing");
  return value;
}
/**
 * The answer to `query` from `source`: the cached one at once, loaded again when its revision is new. A failed
 * refresh keeps the last value and reports the error beside it.
 */
export function useCachedQuery<T>(
  source: FilesCache,
  query: Query<T>,
  enabled = true,
) {
  const { key, revision } = query;
  const entry = useSyncExternalStore(
    (listener) => source.subscribe(key, listener),
    () => source.get(key),
  );
  useEffect(() => {
    if (enabled) source.load(query);
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- The key and revision name the request.
  }, [source, key, revision, enabled]);
  return {
    value: entry?.value as T | undefined,
    error: entry?.error,
    retry: () => source.load(query, true),
  };
}
export function useQuery<T>(query: Query<T>) {
  return useCachedQuery(cache, query, useFolderFiles().ready);
}
