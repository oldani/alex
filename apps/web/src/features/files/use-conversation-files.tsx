import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useRefState, useWatch } from "@earendil-works/chord/react";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import type { Held } from "@earendil-works/chord";
import { ConversationFiles, type Change } from "@plugins/files/contract";
import { useOptionalHold } from "@/lib/chord";
import { errorMessage } from "@/lib/api";
import { QueryCache } from "./query-cache";

/** A request with the key its answer is cached under. */
export type Query<T> = { key: string; request: () => Promise<T> };
type Ref = Held<typeof ConversationFiles>;
const emptyChanges: Change[] = [];
/** Answers by conversation and query, kept while the page lives, so revisits and Back show at once. */
const caches = new Map<string, QueryCache<unknown>>();
function cacheFor(id: string) {
  const cache = caches.get(id) ?? new QueryCache<unknown>(300);
  caches.set(id, cache);
  return cache;
}
/** A commit and anything read at one never change; everything else follows the folder. */
const followsFolder = (key: string) => !/^(commit:|diff@)/.test(key);

function useFilesData(id: string | undefined) {
  const ref = useOptionalHold(
    ConversationFiles,
    id === undefined ? undefined : { conversation: id, watch: false },
  );
  const state = useRefState(ref);
  const revision = useWatch(ref?.revision) ?? 0;
  const repo = useWatch(ref?.repo),
    changes = useWatch(ref?.changes),
    truncated = useWatch(ref?.truncated) ?? false;
  const cache = useMemo(
    () => (id === undefined ? undefined : cacheFor(id)),
    [id],
  );
  useEffect(() => {
    void revision;
    cache?.invalidate(followsFolder);
  }, [cache, revision]);
  return useMemo(() => {
    const current = (): Ref => {
      if (!ref) throw new Error("Files are still loading");
      return ref;
    };
    const query = <T,>(key: string, request: (r: Ref) => Promise<T>) => ({
      key,
      request: async () => request(current()),
    });
    return {
      id,
      ready: Boolean(ref) && repo !== undefined,
      error:
        state?.kind === "failed"
          ? state.cause.error.message
          : state?.kind === "ended"
            ? state.error.message
            : "",
      retry: () => ref?.retry(),
      repo,
      revision,
      changes: changes ?? emptyChanges,
      truncated,
      cache,
      queries: {
        files: () => query("files", (r) => r.files({}, ctx)),
        read: (path: string) =>
          query(`read:${path}`, (r) => r.read({ path }, ctx)),
        diff: (path: string, commit?: string) =>
          query(commit ? `diff@${commit}:${path}` : `diff:${path}`, (r) =>
            r.diff(commit ? { path, commit } : { path }, ctx),
          ),
        log: (limit: number) =>
          query(`log:${limit}`, (r) => r.log({ skip: 0, limit }, ctx)),
        commit: (hash: string) =>
          query(`commit:${hash}`, (r) => r.commit({ hash }, ctx)),
      },
      /** Starts loading what a tap opens, together with its navigation step. */
      prefetch<T>({ key, request }: Query<T>) {
        if (cache && ref && !cache.fresh(key)) cache.prefetch(key, request);
      },
    };
  }, [id, ref, state, repo, revision, changes, truncated, cache]);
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
 * The answer to `query`: the cached one at once, refreshed in the background when the folder changed since. A key
 * without an answer yet is `undefined` until it arrives.
 */
export function useQuery<T>(query: Query<T>) {
  const { cache, revision, ready } = useConversationFiles();
  const { key } = query;
  const cached = () => cache?.get(key) as T | undefined;
  type Shown = { key: string; value: T | undefined; error?: string };
  const [shown, setShown] = useState<Shown>(() => ({ key, value: cached() }));
  const [attempt, setAttempt] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the key names the request; revision and attempt refetch.
  useEffect(() => {
    if (!cache || !ready) return;
    void revision;
    void attempt;
    let current = true;
    const value = cache.get(key) as T | undefined;
    setShown((previous) =>
      previous.key === key && previous.value !== undefined
        ? previous
        : { key, value },
    );
    if (value !== undefined && cache.fresh(key)) return;
    (cache.fetch(key, query.request) as Promise<T>).then(
      (next) => current && setShown({ key, value: next }),
      (e) =>
        current && setShown((p) => ({ ...p, key, error: errorMessage(e) })),
    );
    return () => {
      current = false;
    };
  }, [cache, ready, key, revision, attempt]);
  const fresh: Shown = shown.key === key ? shown : { key, value: cached() };
  return {
    value: fresh.value,
    error: fresh.value === undefined ? fresh.error : undefined,
    retry: () => setAttempt((n) => n + 1),
  };
}
