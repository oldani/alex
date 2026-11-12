// Adapted from pi/apps/p2/src/runtime/worker.ts (MIT).
import type {
  Watchable,
  WatchHandle,
  WatchCall,
} from "@earendil-works/chord/watch";
import {
  BACKGROUND_CONTEXT,
  type Context,
} from "@earendil-works/chord/context";
type Counts = Readonly<Record<string, number>>;
/**
 * What keeps the worker alive besides held references: calls under way, viewers, and Durable tasks. A JSON
 * watchable of those counts (`workerMain`'s `busy`): the worker is idle when every count is zero.
 */
export class Liveness implements Watchable<Counts> {
  #stopping = false;
  #counts: Counts = { activeCalls: 0, viewers: 0, durableTasks: 0 };
  readonly #listeners = new Set<() => void>();
  get value() {
    return this.#counts;
  }
  /**
   * Whether the worker process is shutting down (set before its host closes). Disposal code tells a stop, after
   * which Durable resumes interrupted work in the next worker, from a plugin removal, whose work must end now.
   */
  get stopping() {
    return this.#stopping;
  }
  stop() {
    this.#stopping = true;
  }
  set(kind: "viewers" | "durableTasks", count: number) {
    if (this.#counts[kind] !== count) this.#set(kind, count);
  }
  async call<T>(fn: () => Promise<T>): Promise<T> {
    this.#set("activeCalls", (this.#counts.activeCalls ?? 0) + 1);
    try {
      return await fn();
    } finally {
      this.#set("activeCalls", (this.#counts.activeCalls ?? 0) - 1);
    }
  }
  #set(kind: string, count: number) {
    this.#counts = { ...this.#counts, [kind]: count };
    for (const notify of [...this.#listeners]) notify();
  }
  /** A watch of the counts (only `workerMain` watches): it gets the newest counts at each change. */
  async watch(): Promise<WatchHandle<Counts>> {
    let listener:
      | ((call: WatchCall<Counts>, ctx: Context) => Promise<void>)
      | undefined;
    const notify = () => {
      void listener?.(
        {
          kind: "value",
          value: this.#counts,
          ops: [["r", this.#counts]],
          retired: false,
        },
        BACKGROUND_CONTEXT,
      );
    };
    let resolveClosed: (end: { kind: "ended" }) => void = () => {};
    const closed = new Promise<{ kind: "ended" }>((resolve) => {
      resolveClosed = resolve;
    });
    const counts = this;
    return {
      get value() {
        return counts.#counts;
      },
      start: (fn) => {
        listener = fn;
        this.#listeners.add(notify);
      },
      stop: async () => {
        this.#listeners.delete(notify);
        resolveClosed({ kind: "ended" });
        return { kind: "ended" };
      },
      closed,
    };
  }
}
