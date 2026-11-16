import {
  defineFacet,
  requireOwner,
  ownerMethods,
  followNative,
} from "@alex/app/v1";
import {
  withoutAbortSignal,
  join,
  listFiles,
  type Context,
} from "@alex/app/v1/node";
import { Extensions, workerOf, HarnessNative } from "@alex/app/v1/worker";
import { hook, GenerationTask } from "@earendil-works/pi-durable";
import type { FileWatcher } from "@earendil-works/pi-durable/env";
import {
  FilesData,
  ConversationFiles,
  type Change,
  type FileDiff,
  type Repo,
} from "./contract.ts";
import * as git from "./git.ts";
import { diskSide, validPath } from "./paths.ts";

const log = (error: unknown) => console.error("files", error);
type State = {
  repo: Repo;
  revision: number;
  changes: Change[];
  truncated: boolean;
};

export default defineFacet((host) => {
  host.serve(FilesData, (_, self) => {
    const worker = workerOf(self);
    // Do not depend on HarnessHost readiness: that would publish our hooks after a fast first request.
    const harnessNative = self.registry(HarnessNative);
    const harness = () => {
      const value = harnessNative.value;
      if (!value) throw new Error("Harness is not open");
      return value;
    };
    const native = self.open(
      async () => {
        const cwd = worker().init.meta.cwd;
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
          const result = await harness()
            .environments.createEnv(cwd)
            .watch(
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
          async files() {
            const listing = await listFiles(
              harness().environments.createEnv(cwd),
              cwd,
            );
            return {
              paths: listing.entries
                .filter((e) => e.kind === "file")
                .map((e) => e.path),
              truncated: listing.truncated,
            };
          },
          /** A file that is gone is `missing`: a definitive answer, not a failure. */
          read: (path: string) => diskSide(cwd, path),
          async diff(path: string, commit?: string): Promise<FileDiff> {
            validPath(path);
            if (!commit) {
              // Before the first commit, or outside git, HEAD has no files.
              const [old, current] = await Promise.all([
                git.blobSide(cwd, "HEAD", path),
                diskSide(cwd, path),
              ]);
              return { path, old, new: current };
            }
            const { hash, parent } = await git.resolveCommit(cwd, commit);
            const [old, current] = await Promise.all([
              git.blobSide(cwd, parent, path),
              git.blobSide(cwd, hash, path),
            ]);
            return { path, old, new: current };
          },
          log: (skip: number, limit: number) => git.log(cwd, skip, limit),
          commit: (hash: string) => git.commit(cwd, hash),
          async close(context: Context) {
            stopped = true;
            await stopWatching(context);
          },
        };
      },
      (n, _reason, ctx) => n.close(ctx),
    );
    self.contribute(Extensions, {
      "alex.files": {
        name: "alex.files",
        hooks: [
          hook(GenerationTask, {
            // The changes badge follows the agent's edits without watching the folder.
            afterTools: async () => {
              await native.value.refresh();
            },
          }),
        ],
      },
    });
    self.onLive(() => native.value.refresh());
    const state = followNative(
      self,
      (changed) => native.value.subscribe(changed),
      () => native.value.state,
    );
    return {
      repo: self.derive([state], ([s]) => s.repo),
      revision: self.derive([state], ([s]) => s.revision),
      changes: self.derive([state], ([s]) => s.changes),
      truncated: self.derive([state], ([s]) => s.truncated),
      files: async () => native.value.files(),
      read: async ({ path }) => native.value.read(path),
      diff: async ({ path, commit }) => native.value.diff(path, commit),
      log: async ({ skip, limit }) => native.value.log(skip, limit),
      commit: async ({ hash }) => native.value.commit(hash),
      watch: async (_, ctx) => {
        await native.value.watch(withoutAbortSignal(ctx));
        return null;
      },
      unwatch: async (_, ctx) => {
        await native.value.unwatch(ctx);
        return null;
      },
    };
  });
  host.serve(ConversationFiles, ({ watch }, principal, self) => {
    requireOwner(principal);
    const data = self.get(FilesData, {});
    if (watch)
      self.open(
        async (ctx) => {
          await data.watch({}, withoutAbortSignal(ctx));
          return null;
        },
        async (_, _reason, ctx) => {
          await data.unwatch({}, ctx);
        },
      );
    return {
      variant: "owner",
      members: {
        repo: data.repo,
        revision: data.revision,
        changes: data.changes,
        truncated: data.truncated,
        ...ownerMethods(data, ["files", "read", "diff", "log", "commit"]),
      },
    };
  });
});
