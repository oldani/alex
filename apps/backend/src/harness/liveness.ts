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
export class Liveness implements Watchable<Readonly<Record<string, number>>> {
  #counts: Readonly<Record<string, number>> = {
    activeCalls: 0,
    viewers: 0,
    durableTasks: 0,
  };
  #listeners = new Set<() => void>();
  stopping = false;
  get value() {
    return this.#counts;
  }
  stop() {
    this.stopping = true;
  }
  set(kind: string, count: number) {
    if (this.#counts[kind] === count) return;
    this.#counts = { ...this.#counts, [kind]: count };
    for (const notify of this.#listeners) notify();
  }
  async call<T>(fn: () => Promise<T>): Promise<T> {
    this.set("activeCalls", (this.#counts.activeCalls ?? 0) + 1);
    try {
      return await fn();
    } finally {
      this.set("activeCalls", (this.#counts.activeCalls ?? 0) - 1);
    }
  }
  async watch(): Promise<WatchHandle<Readonly<Record<string, number>>>> {
    let listener:
      | ((
          call: WatchCall<Readonly<Record<string, number>>>,
          ctx: Context,
        ) => Promise<void>)
      | undefined;
    const counts = this;
    let resolveClosed: (end: { kind: "ended" }) => void = () => {};
    const closed = new Promise<{ kind: "ended" }>((resolve) => {
      resolveClosed = resolve;
    });
    const notify = () => {
      void listener?.(
        {
          kind: "value",
          value: this.value,
          ops: [["r", this.value]],
          retired: false,
        },
        BACKGROUND_CONTEXT,
      );
    };
    return {
      get value() {
        return counts.value;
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
