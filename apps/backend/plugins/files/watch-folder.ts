import { join } from "node:path";
import {
  withoutAbortSignal,
  type Context,
  type ExecutionEnv,
} from "@alex/app/v1/node";
import type { FileWatcher } from "@earendil-works/pi-durable/env";
import type { Repo, WorkingChange } from "./contract.ts";
import * as git from "./git/read.ts";

const log = (error: unknown) => console.error("files", error);
type State = {
  repo: Repo;
  revision: number;
  changes: WorkingChange[];
  truncated: boolean;
  staged: number;
};

export function watchFolder(cwd: string, env: (cwd: string) => ExecutionEnv) {
  let state: State = {
    repo: null,
    // Starts from the clock, so a restarted worker never repeats a revision pages already cached answers for.
    revision: Date.now(),
    changes: [],
    truncated: false,
    staged: 0,
  };
  let location: git.Location | null = null;
  const listeners = new Set<() => void>();
  let refreshes = 0;
  let newest: Promise<void> = Promise.resolve();
  /**
   * Reads the folder's git status again. Only the newest refresh publishes; an older one resolves once the newest
   * has, so a caller always waits for a state read after it called.
   */
  function refresh(): Promise<void> {
    const ticket = ++refreshes;
    newest = (async () => {
      // Located each time: the folder may have become a repository, or stopped being one.
      const found = await git.locate(cwd);
      const next = found
        ? await git.status(cwd, found)
        : { repo: null, changes: [], truncated: false, staged: 0 };
      if (ticket !== refreshes) return newest;
      location = found;
      state = { ...next, revision: state.revision + 1 };
      for (const fn of listeners) fn();
    })();
    return newest;
  }
  const refreshQuietly = () => refresh().catch(log);
  /** The tail of the write queue; a failed write doesn't break the chain. */
  let writes: Promise<unknown> = Promise.resolve();

  let watchers = 0;
  let watcher: FileWatcher | undefined;
  let debounce: ReturnType<typeof setTimeout> | undefined;
  let polling: ReturnType<typeof setInterval> | undefined;
  let stopped = false;
  async function watch(context: Context) {
    await refresh();
    if (watcher || polling || stopped || !watchers) return;
    const changed = () => {
      if (!stopped && watchers) void refreshQuietly();
    };
    const fallback = () => {
      polling ??= setInterval(changed, 5000);
      polling.unref();
    };
    const result = await env(cwd).watch(
      [
        {
          path: cwd,
          recursive: true,
          exclude: { names: [".git", "node_modules"] },
        },
        // Any folder can be browsed; git's HEAD and index add commits and staging.
        ...(location
          ? [
              { path: join(location.gitDir, "HEAD") },
              { path: join(location.gitDir, "index") },
            ]
          : []),
      ],
      (event) => {
        if (event.kind === "failed") {
          log(event.error);
          fallback();
          return;
        }
        clearTimeout(debounce);
        debounce = setTimeout(changed, 500);
      },
      withoutAbortSignal(context),
    );
    if (result.ok) watcher = result.value;
    else {
      log(result.error);
      fallback();
    }
    // Edits made while the watcher started would otherwise wait for the next one.
    changed();
  }
  async function stopWatching(context: Context) {
    clearTimeout(debounce);
    clearInterval(polling);
    polling = undefined;
    const active = watcher;
    watcher = undefined;
    await active?.stop(context);
  }

  return {
    cwd,
    env,
    get state() {
      return state;
    },
    subscribe(fn: () => void) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    refresh: refreshQuietly,
    /**
     * Runs one owner write after the ones before it in this folder object, then refreshes, so the reply comes after
     * the state it changed. Other processes have their own queues; Git refuses a write that meets theirs.
     */
    write<T>(fn: () => Promise<T>): Promise<T> {
      const run = writes.then(async () => {
        try {
          return await fn();
        } finally {
          await refresh().catch(log);
        }
      });
      writes = run.catch(() => {});
      return run;
    },
    async watch(context: Context) {
      watchers++;
      await watch(context);
    },
    async unwatch(context: Context) {
      watchers = Math.max(0, watchers - 1);
      if (!watchers) await stopWatching(context);
    },
    async close(context: Context) {
      stopped = true;
      await stopWatching(context);
    },
  };
}
export type WatchedFolder = ReturnType<typeof watchFolder>;
