import {
  defineFacet,
  defineState,
  requireOwner,
  ownerMethods,
  domainError,
  followNative,
  query,
  obj,
  str,
  int,
  nullable,
} from "@alex/app/v1";
import {
  withoutAbortSignal,
  join,
  listFiles,
  type Context,
} from "@alex/app/v1/node";
import { Extensions, workerOf, HarnessNative } from "@alex/app/v1/worker";
import { hook, GenerationTask, ToolTask } from "@earendil-works/pi-durable";
import type { FileWatcher } from "@earendil-works/pi-durable/env";
import {
  FilesData,
  ConversationFiles,
  type Repo,
  type FileChange,
  type FileDiff,
} from "./contract.ts";
import { Counted } from "./tables.ts";
import {
  openSnapshotStore,
  type Snapshot,
  type SnapshotStore,
} from "./store.ts";
import { authoredFiles, changedFiles } from "./attribution.ts";
import { checkedPath, diskSide } from "./paths.ts";
import { treeSide } from "./contents.ts";

const MAX_DIFF_FILES = 50;
const MAX_DIFF_BYTES = 4 * 1024 * 1024;
const START_TIMEOUT_MS = 5000;
const log = (error: unknown) => console.error("files", error);
/** The open tool round's start snapshot, so a worker restart mid-round still attributes it. */
const Round = defineState("alex.files-round", {
  schema: obj({
    start: nullable(obj({ tree: str(), head: nullable(str()), at: int() })),
  }),
  version: 1,
  persist: true,
  initial: () => ({ start: null }),
  checkpointWhen: () => true,
});
async function within<T>(work: Promise<T>, ms: number): Promise<T | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
/**
 * Where the conversation is between model requests and tool rounds: `armed` once a request starts (its start
 * snapshot runs while the model answers), `round` from the round's first tool until `afterTools`. Within a run, a
 * round's end snapshot is the next round's start, so only a run's first request takes a fresh one.
 */
type Phase =
  | { kind: "idle" }
  | { kind: "armed"; start: Promise<Snapshot | undefined> }
  | { kind: "round"; start: Promise<Snapshot | undefined> };
type State = { repo: Repo; revision: number; changes: FileChange[] };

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
    const counted = self.table(Counted);
    const round = self.state(Round);
    const native = self.open(
      async () => {
        const { init } = worker();
        const cwd = init.meta.cwd;
        let state: State = { repo: null, revision: 0, changes: [] };
        let currentTree: string | undefined;
        const listeners = new Set<() => void>();
        // Snapshots share one private index, so every snapshot runs on this queue.
        let queue: Promise<unknown> = Promise.resolve();
        function serial<T>(fn: () => Promise<T>): Promise<T> {
          const next = queue.then(fn);
          queue = next.catch(log);
          return next;
        }
        let store: SnapshotStore | null = null;
        /** The store, found again if the folder became a repository since. */
        const ensureStore = () =>
          serial(async () => {
            if (store) return store;
            store = await openSnapshotStore({
              cwd,
              home: init.home,
              id: init.conversation,
            });
            if (store) {
              state = { ...state, repo: await store.repo() };
              publish();
            }
            return store;
          });
        const snapshot = () =>
          ensureStore().then((s) => s && serial(() => s.snapshot()));
        function publish() {
          for (const fn of listeners) fn();
        }
        async function countedRows(context: Context) {
          return (await counted.page(query(Counted), 100_000, context)).items;
        }
        let refreshes = 0;
        /** Recomputes `changes` against `tree`, the folder as it is now. Only the newest refresh publishes. */
        async function refresh(context: Context, tree?: string) {
          const ticket = ++refreshes;
          const s = await ensureStore();
          if (!s) return;
          const current = tree ?? (await snapshot())?.tree;
          if (!current) return;
          const groups = new Map<string, string[]>();
          for (const row of await countedRows(context))
            groups.set(row.base_tree, [
              ...(groups.get(row.base_tree) ?? []),
              row.path,
            ]);
          const changes: FileChange[] = [];
          for (const [base, paths] of groups)
            changes.push(...(await changedFiles(s, base, current, paths)));
          if (ticket !== refreshes) return;
          state = {
            repo: await s.repo(),
            revision: state.revision + (currentTree === current ? 0 : 1),
            changes,
          };
          currentTree = current;
          publish();
        }

        let phase: Phase = { kind: "idle" };
        /** The last round's end, while its run goes on. */
        let last: Snapshot | undefined;
        const tracked = (start: Promise<Snapshot | undefined>) =>
          start.catch((error) => {
            log(error);
            return undefined;
          });
        async function beforeTool(context: Context) {
          if (phase.kind !== "round") {
            const saved = round.value.start;
            const start: Promise<Snapshot | undefined> = saved
              ? Promise.resolve(saved)
              : phase.kind === "armed"
                ? phase.start
                : tracked(snapshot().then((s) => s ?? undefined));
            phase = {
              kind: "round",
              start: within(start, START_TIMEOUT_MS).then(async (value) => {
                if (value && !saved)
                  await round.change((r) => {
                    r.start = value;
                  }, context);
                return value;
              }),
            };
          }
          await phase.start;
        }
        async function afterTools(context: Context) {
          // After a worker restart mid-round, the persisted start stands in for the lost phase.
          const start =
            phase.kind === "round"
              ? await phase.start
              : (round.value.start ?? undefined);
          phase = { kind: "idle" };
          if (!start) return;
          try {
            const s = await ensureStore();
            const end = await snapshot();
            if (!s || !end) return;
            last = end;
            const authored = await authoredFiles(s, start, end);
            const known = new Set(
              (await countedRows(context)).map((r) => r.path),
            );
            const added = authored.filter((f) => !known.has(f.path));
            if (added.length)
              await self.tx((tx) => {
                for (const f of added)
                  tx.put(counted, { path: f.path, base_tree: start.tree });
              }, context);
            await refresh(context, end.tree);
          } finally {
            if (round.value.start)
              await round.change((r) => {
                r.start = null;
              }, context);
          }
        }

        let watchers = 0;
        let watcher: FileWatcher | undefined;
        let debounce: ReturnType<typeof setTimeout> | undefined;
        let polling: ReturnType<typeof setInterval> | undefined;
        let stopped = false;
        async function watch(context: Context) {
          const s = await ensureStore();
          if (!s || watcher || polling || stopped || !watchers) return;
          const changed = () => {
            if (!stopped && watchers) refresh(context).catch(log);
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
                { path: join(s.gitDir, "HEAD") },
                { path: join(s.gitDir, "index") },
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

        type Record = { change: FileChange; base: string };
        async function records(context: Context): Promise<Record[]> {
          const bases = new Map(
            (await countedRows(context)).map((r) => [r.path, r.base_tree]),
          );
          return state.changes.flatMap((change) => {
            const base = bases.get(change.path);
            return base ? [{ change, base }] : [];
          });
        }
        async function load({ change, base }: Record): Promise<FileDiff> {
          const s = await ensureStore();
          if (!s) throw domainError("file_not_found", "File not found");
          const [old, current] = await Promise.all([
            treeSide(s, base, change.path),
            diskSide(cwd, change.path),
          ]);
          return {
            path: change.path,
            status: change.status,
            old,
            new: current,
          };
        }

        return {
          get state() {
            return state;
          },
          subscribe(fn: () => void) {
            listeners.add(fn);
            return () => listeners.delete(fn);
          },
          refresh: (context: Context) => refresh(context),
          /**
           * A request never overlaps a tool round, so a round still open here never reached `afterTools` (an abort or
           * a crash): it is dropped, so its start can't claim idle edits.
           */
          async request(context: Context) {
            if (phase.kind === "armed") return;
            phase = {
              kind: "armed",
              start: last
                ? Promise.resolve(last)
                : tracked(snapshot().then((s) => s ?? undefined)),
            };
            if (round.value.start)
              await round.change((r) => {
                r.start = null;
              }, context);
          },
          /** A response without tool calls ends the run: the next one starts from a fresh snapshot. */
          responded(toolUse: boolean) {
            if (toolUse) return;
            last = undefined;
            phase = { kind: "idle" };
          },
          beforeTool,
          afterTools,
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
          async read(path: string) {
            const side = await diskSide(cwd, path);
            if (side.kind === "missing")
              throw domainError("file_not_found", "File not found");
            return side;
          },
          async diff(path: string, context: Context) {
            await checkedPath(cwd, path);
            const record = (await records(context)).find(
              (r) => r.change.path === path,
            );
            if (!record)
              throw domainError(
                "file_not_found",
                "File not found in this conversation's changes",
              );
            return load(record);
          },
          async diffs(context: Context) {
            const all = await records(context);
            const files: FileDiff[] = [];
            const more: string[] = [];
            let bytes = 0,
              next = 0;
            while (
              next < all.length &&
              files.length < MAX_DIFF_FILES &&
              bytes < MAX_DIFF_BYTES
            ) {
              const batch = all.slice(next, next + 4);
              next += batch.length;
              for (const file of await Promise.all(batch.map(load))) {
                const size = [file.old, file.new].reduce(
                  (n, s) =>
                    n + (s.kind === "text" ? Buffer.byteLength(s.text) : 0),
                  0,
                );
                if (
                  files.length < MAX_DIFF_FILES &&
                  bytes + size <= MAX_DIFF_BYTES
                ) {
                  bytes += size;
                  files.push(file);
                } else more.push(file.path);
              }
            }
            more.push(...all.slice(next).map((r) => r.change.path));
            return { files, more };
          },
          async close(context: Context) {
            stopped = true;
            await stopWatching(context);
            await queue;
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
            beforeRequest: async (_request, _api, ctx) => {
              await native.value.request(withoutAbortSignal(ctx)).catch(log);
              return undefined;
            },
            afterResponse: (message) => {
              native.value.responded(message.stopReason === "toolUse");
            },
            afterTools: async (_assistant, _results, _api, ctx) => {
              await native.value.afterTools(withoutAbortSignal(ctx)).catch(log);
            },
          }),
          hook(ToolTask, {
            beforeTool: async (call, _api, ctx) => {
              if (!call.parent)
                await native.value
                  .beforeTool(withoutAbortSignal(ctx))
                  .catch(log);
              return undefined;
            },
          }),
        ],
      },
    });
    self.onLive((ctx) => native.value.refresh(ctx));
    const state = followNative(
      self,
      (changed) => native.value.subscribe(changed),
      () => native.value.state,
    );
    return {
      repo: self.derive([state], ([s]) => s.repo),
      revision: self.derive([state], ([s]) => s.revision),
      changes: self.derive([state], ([s]) => s.changes),
      files: async () => native.value.files(),
      read: async ({ path }) => native.value.read(path),
      diff: async ({ path }, ctx) => native.value.diff(path, ctx),
      diffs: async (_, ctx) => native.value.diffs(ctx),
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
        ...ownerMethods(data, ["files", "read", "diff", "diffs"]),
      },
    };
  });
});
