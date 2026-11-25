import {
  join,
  withoutAbortSignal,
  type Context,
  type ExecutionEnv,
} from "@alex/app/v1/node";
import type { FileWatcher } from "@earendil-works/pi-durable/env";
import type { Repo, WorkingChange } from "./contract.ts";
import * as git from "./git.ts";

const log = (error: unknown) => console.error("files", error);
type State = {
  repo: Repo;
  revision: number;
  changes: WorkingChange[];
  truncated: boolean;
};

export function watchFolder(cwd: string, env: (cwd: string) => ExecutionEnv) {
  let state: State = {
    repo: null,
    // Starts from the clock, so a restarted worker never repeats a revision pages already cached answers for.
    revision: Date.now(),
    changes: [],
    truncated: false,
  };
  let location: git.Location | null = null;
  const listeners = new Set<() => void>();
  let refreshes = 0;
  /** Reads the folder's git status again. Only the newest refresh publishes. */
  async function refresh() {
    const ticket = ++refreshes;
    // Located each time: the folder may have become a repository, or stopped being one.
    const found = await git.locate(cwd);
    const next = found
      ? await git.status(cwd, found)
      : { repo: null, changes: [], truncated: false };
    if (ticket !== refreshes) return;
    location = found;
    state = { ...next, revision: state.revision + 1 };
    for (const fn of listeners) fn();
  }
  const refreshQuietly = () => refresh().catch(log);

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
