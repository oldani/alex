/**
 * Answers to files queries, kept while the page lives so revisits show at once.
 *
 * A query names the folder revision it is for (immutable queries use a constant). An entry remembers the revision it
 * last tried, so whether to fetch is a comparison, never a separate invalidation step: a new revision makes every
 * folder query load again while it keeps showing the old value. The latest request wins; an older answer arriving
 * later is dropped. A refresh that answers what is already shown changes nothing, so every tool round (a new
 * revision) re-renders only what really changed.
 */
export type Query<T> = {
  key: string;
  revision: number;
  request: () => Promise<T>;
};
export type Entry = {
  value?: unknown;
  /** The last attempt failed; `value`, if any, is the answer before it. */
  error?: string;
};
type Stored = {
  entry: Entry;
  /** The answer's rough memory: its JSON length, in UTF-16 code units. */
  size: number;
  /** The revision of the last attempt: answered, in flight, or failed. */
  tried?: number;
  /** The request in flight, if any. */
  request?: number | undefined;
};

export class FilesCache {
  readonly #stored = new Map<string, Stored>();
  readonly #listeners = new Map<string, Set<() => void>>();
  readonly #budget: number;
  #size = 0;
  #requests = 0;
  /** `budget`: total answer size kept across conversations, in UTF-16 code units. */
  constructor(budget = 16 * 1024 * 1024) {
    this.#budget = budget;
  }
  get(key: string): Entry | undefined {
    return this.#stored.get(key)?.entry;
  }
  subscribe(key: string, listener: () => void) {
    const set = this.#listeners.get(key) ?? new Set();
    set.add(listener);
    this.#listeners.set(key, set);
    return () => {
      set.delete(listener);
      if (!set.size) this.#listeners.delete(key);
    };
  }
  /** Loads `query` unless its revision was already tried; `force` tries again, as a retry does. */
  load<T>(query: Query<T>, force = false) {
    const stored = this.#touch(query.key);
    if (!force && stored.tried === query.revision) return;
    const id = ++this.#requests;
    stored.tried = query.revision;
    stored.request = id;
    query.request().then(
      (value) => {
        if (stored.request !== id) return;
        stored.request = undefined;
        const json = JSON.stringify(value) ?? "";
        // Compared as JSON again rather than kept as JSON, which would hold every answer twice.
        const same =
          "value" in stored.entry &&
          !stored.entry.error &&
          json.length === stored.size &&
          json === JSON.stringify(stored.entry.value);
        if (!same) {
          this.#size += json.length - stored.size;
          stored.size = json.length;
          this.#set(query.key, stored, { value });
        }
        this.#evict();
      },
      (error: unknown) => {
        if (stored.request !== id) return;
        stored.request = undefined;
        this.#set(query.key, stored, {
          ...stored.entry,
          error: error instanceof Error ? error.message : String(error),
        });
      },
    );
  }
  /** The entry for `key`, moved to the most recently used end. */
  #touch(key: string): Stored {
    const stored = this.#stored.get(key) ?? { entry: {}, size: 0 };
    this.#stored.delete(key);
    this.#stored.set(key, stored);
    return stored;
  }
  #set(key: string, stored: Stored, entry: Entry) {
    stored.entry = entry;
    for (const listener of this.#listeners.get(key) ?? []) listener();
  }
  /** Drops the least recently used answers nobody shows until the total fits the budget. */
  #evict() {
    for (const [key, stored] of this.#stored) {
      if (this.#size <= this.#budget) return;
      if (this.#listeners.has(key) || stored.request !== undefined) continue;
      this.#stored.delete(key);
      this.#size -= stored.size;
    }
  }
}
