import type { Stage } from "@plugins/files/contract";
import { createMemo } from "solid-js";
import type { AppData } from "@/data/app-data";
import { targetKey, type CheckoutTarget } from "@/data/checkout";

/** A view stacked over the Files or Changes list: a file, a diff, or a commit. */
export type PanelView =
  | { kind: "file"; path: string }
  | { kind: "diff"; path: string; stage?: Stage; commit?: string }
  | { kind: "commit"; hash: string; short: string };

/**
 * Answers by query, kept in a small LRU. A query names the revision it is for: the same revision answers its promise
 * again, a newer one asks again. An answer equal to the one before it resolves to that same object, so what reads it
 * (a parsed diff, a tree) doesn't run again when a refresh changed nothing there. A failed read is dropped, so the next
 * read asks again.
 */
export function createQueryCache(limit = 64) {
  type Entry = {
    revision: number;
    promise: Promise<unknown>;
    /** The last answer for the query, at any revision, and the length of its JSON. */
    last: { value?: unknown; size?: number };
  };
  const entries = new Map<string, Entry>();
  return <T>(key: string, revision: number, load: () => Promise<T>) => {
    const hit = entries.get(key);
    if (hit) entries.delete(key);
    if (hit?.revision === revision) {
      entries.set(key, hit);
      return hit.promise as Promise<T>;
    }
    const last = hit?.last ?? {};
    const promise = load().then((value) => {
      const json = JSON.stringify(value) ?? "";
      // Compared as JSON again rather than kept as JSON, which would hold every answer twice.
      if (
        "value" in last &&
        last.size === json.length &&
        JSON.stringify(last.value) === json
      )
        return last.value as T;
      last.value = value;
      last.size = json.length;
      return value;
    });
    const entry: Entry = { revision, promise, last };
    promise.catch(() => {
      if (entries.get(key) === entry) entries.delete(key);
    });
    entries.set(key, entry);
    while (entries.size > limit) {
      const oldest = entries.keys().next().value;
      if (oldest === undefined) break;
      entries.delete(oldest);
    }
    return promise;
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
  const cached = createQueryCache();
  /** The query under this folder's key, at the folder's revision. */
  const at = <T>(query: string, load: () => Promise<T>) =>
    cached(`${key()}:${query}`, files.revision() ?? 0, load);
  return {
    target,
    key,
    files,
    /**
     * Reads by query, at the folder's revision, kept in a small LRU so revisits answer at once. Called in a memo, they
     * track the revision: a refresh reads again, and an unchanged answer is the same object.
     */
    query: {
      files: () => at("files", () => files.files()),
      read: (path: string) => at(`read:${path}`, () => files.read(path)),
      diff: (input: { path: string; stage?: Stage; commit?: string }) =>
        // A commit never changes: it's read once, at a fixed revision.
        input.commit
          ? cached(`${key()}:diff@${input.commit}:${input.path}`, 0, () =>
              files.diff(input),
            )
          : at(`diff:${input.stage ?? "head"}:${input.path}`, () =>
              files.diff(input),
            ),
      commit: (hash: string) =>
        cached(`${key()}:commit:${hash}`, 0, () => files.commit(hash)),
    },
  };
}

export type Folder = ReturnType<typeof createFolder>;
