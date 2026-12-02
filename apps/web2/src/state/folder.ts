import type { Stage } from "@plugins/files/contract";
import { createMemo } from "solid-js";
import type { AppData } from "@/data/app-data";
import { targetKey, type CheckoutTarget } from "@/data/checkout";

/** A view stacked over the Files or Changes list: a file, a diff, or a commit. */
export type PanelView =
  | { kind: "file"; path: string }
  | { kind: "diff"; path: string; stage?: Stage; commit?: string }
  | { kind: "commit"; hash: string; short: string };

/** A small LRU of promises. */
export function createCache(limit = 32) {
  const entries = new Map<string, Promise<unknown>>();
  return <T>(key: string, load: () => Promise<T>): Promise<T> => {
    const hit = entries.get(key);
    if (hit) {
      entries.delete(key);
      entries.set(key, hit);
      return hit as Promise<T>;
    }
    const value = load();
    entries.set(key, value);
    value.catch(() => entries.delete(key));
    while (entries.size > limit) {
      const oldest = entries.keys().next().value;
      if (oldest === undefined) break;
      entries.delete(oldest);
    }
    return value;
  };
}

/**
 * A folder and its reads, held unwatched by its owner for as long as the owner lives (the conversation's state, or
 * the project choice), so the Files and Changes panels, the top bar and the review form show it at once. A panel adds
 * a watch while it shows the folder (`useWatch`); a new target is another folder, under its own `key`.
 */
export function createFolder(
  data: AppData,
  target: () => CheckoutTarget | undefined,
) {
  const files = data.checkout.useFiles(target);
  /** The checkout's key, as `targetKey` writes it: the cache and the tree's open folders are kept by it. */
  const key = createMemo(() => {
    const value = target();
    return value && targetKey(value);
  });
  const cached = createCache();
  const at = (...parts: unknown[]) =>
    [key(), files.revision() ?? 0, ...parts].join(":");
  return {
    target,
    key,
    files,
    /**
     * Reads keyed by `[folder, revision, query]`, kept in a small LRU so revisits answer at once. Called in a memo,
     * they track the revision: a refresh reads again.
     */
    query: {
      files: () => cached(at("files"), () => files.files()),
      read: (path: string) => cached(at("read", path), () => files.read(path)),
      diff: (input: { path: string; stage?: Stage; commit?: string }) =>
        cached(
          at("diff", input.path, input.stage ?? "", input.commit ?? ""),
          () => files.diff(input),
        ),
      // A commit never changes: no revision in its key.
      commit: (hash: string) =>
        cached(`${key()}:commit:${hash}`, () => files.commit(hash)),
    },
  };
}

export type Folder = ReturnType<typeof createFolder>;
