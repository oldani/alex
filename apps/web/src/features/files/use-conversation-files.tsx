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
import type { Held } from "@earendil-works/chord";
import { ConversationFiles, type Change } from "@plugins/files/contract";
import { useOptionalHold } from "@/lib/chord";
import { FilesCache, type Query } from "./files-cache";

type Ref = Held<typeof ConversationFiles>;
const emptyChanges: Change[] = [];
/** One budget for every conversation's answers. */
const cache = new FilesCache();
/** Commits and anything read at one never change: their revision is fixed. */
const IMMUTABLE = 0;

function useFilesData(id: string | undefined) {
  const ref = useOptionalHold(
    ConversationFiles,
    id === undefined ? undefined : { conversation: id, watch: false },
  );
  const state = useRefState(ref);
  const revision = useWatch(ref?.revision);
  const repo = useWatch(ref?.repo),
    changes = useWatch(ref?.changes),
    truncated = useWatch(ref?.truncated) ?? false;
  return useMemo(() => {
    const ready = Boolean(ref) && repo !== undefined && revision !== undefined;
    const query = <T,>(
      key: string,
      at: number,
      request: (r: Ref) => Promise<T>,
    ): Query<T> => ({
      key: `${id}\0${key}`,
      revision: at,
      request: async () => {
        if (!ref) throw new Error("Files are still loading");
        return request(ref);
      },
    });
    const folder = revision ?? -1;
    return {
      id,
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
      truncated,
      queries: {
        files: () => query("files", folder, (r) => r.files({}, ctx)),
        read: (path: string) =>
          query(`read:${path}`, folder, (r) => r.read({ path }, ctx)),
        diff: (path: string, commit?: string) =>
          commit
            ? query(`diff@${commit}:${path}`, IMMUTABLE, (r) =>
                r.diff({ path, commit }, ctx),
              )
            : query(`diff:${path}`, folder, (r) => r.diff({ path }, ctx)),
        log: (skip: number, limit: number) =>
          query(`log:${skip}:${limit}`, folder, (r) =>
            r.log({ skip, limit }, ctx),
          ),
        commit: (hash: string) =>
          query(`commit:${hash}`, IMMUTABLE, (r) => r.commit({ hash }, ctx)),
      },
      /** Starts loading what a tap opens, together with its navigation step. */
      prefetch<T>(query: Query<T>) {
        if (ready) cache.load(query);
      },
    };
  }, [id, ref, state, repo, revision, changes, truncated]);
}
export type ConversationFilesState = ReturnType<typeof useFilesData>;

const Files = createContext<ConversationFilesState | null>(null);
/** One hold of the conversation's files for the header and the panel, so opening the panel waits for nothing. */
export function ConversationFilesProvider({
  id,
  children,
}: {
  id: string | undefined;
  children: ReactNode;
}) {
  return <Files.Provider value={useFilesData(id)}>{children}</Files.Provider>;
}
export function useConversationFiles() {
  const value = useContext(Files);
  if (!value) throw new Error("ConversationFilesProvider is missing");
  return value;
}
/** Keeps the folder watched while mounted, so edits made outside tool rounds show up. */
export function useWatchFolder(id: string) {
  useOptionalHold(ConversationFiles, { conversation: id, watch: true });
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
  // biome-ignore lint/correctness/useExhaustiveDependencies: the key and revision name the request.
  useEffect(() => {
    if (enabled) source.load(query);
  }, [source, key, revision, enabled]);
  return {
    value: entry?.value as T | undefined,
    error: entry?.error,
    retry: () => source.load(query, true),
  };
}
export function useQuery<T>(query: Query<T>) {
  return useCachedQuery(cache, query, useConversationFiles().ready);
}
