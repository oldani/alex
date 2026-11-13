import {
  defineFacet,
  requireOwner,
  ownerMethods,
  domainError,
  followNative,
  query,
} from "@alex/app/v1";
import { withoutAbortSignal, join } from "@alex/app/v1/node";
import {
  Extensions,
  workerOf,
  harnessOf,
  listFiles,
} from "@alex/app/v1/worker";
import type { Context } from "@earendil-works/chord/context";
import {
  hook,
  GenerationTask,
  ToolTask,
  LiveDoc,
} from "@earendil-works/pi-durable";
import {
  FilesData,
  ConversationFiles,
  type Repo,
  type FileChange,
  type Step,
} from "./contract.ts";
import { Steps, StepFiles, Files, Pending } from "./tables.ts";
import { openSnapshotStore, type Snapshot } from "./store.ts";
import { countedFiles, changedFiles } from "./attribution.ts";
import { checkedPath, diskSide } from "./paths.ts";
import { treeSide } from "./contents.ts";
import type { FileDiff, ChangesView } from "./contract.ts";
import type { FileWatcher } from "@earendil-works/pi-durable/env";

const log = (error: unknown) => console.error("files", error);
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
export default defineFacet((host) => {
  host.serve(FilesData, (_, self) => {
    const worker = workerOf(self),
      harness = harnessOf(self);
    const steps = self.table(Steps),
      stepFiles = self.table(StepFiles),
      files = self.table(Files),
      pending = self.table(Pending);
    const native = self.open(
      async () => {
        const { init } = worker();
        let store: Awaited<ReturnType<typeof openSnapshotStore>> = null;
        let state: {
          repo: Repo;
          revision: number;
          changes: FileChange[];
          steps: Step[];
        } = {
          repo: null,
          revision: 0,
          changes: [],
          steps: [],
        };
        const listeners = new Set<() => void>();
        const publish = () => {
          for (const fn of listeners) fn();
        };
        let queue: Promise<unknown> = Promise.resolve();
        function serial<T>(fn: () => Promise<T>): Promise<T> {
          const next = queue.then(fn);
          queue = next.catch(log);
          return next;
        }
        let holders = 0;
        let watcher: FileWatcher | undefined;
        let debounce: ReturnType<typeof setTimeout> | undefined;
        let polling: ReturnType<typeof setInterval> | undefined;
        let stopped = false;
        let round = false;
        let currentTree: string | undefined;
        async function watch(context: Context) {
          if (!store || !holders || watcher || stopped) return;
          const display = () => {
            if (!round && !stopped && holders)
              void serial(() => refresh(context)).catch(log);
          };
          const fallback = () => {
            polling ??= setInterval(display, 5000);
            polling.unref();
          };
          const result = await harness()
            .environments.createEnv(init.meta.cwd)
            .watch(
              [
                {
                  path: init.meta.cwd,
                  recursive: true,
                  exclude: { names: [".git", "node_modules"] },
                },
                { path: join(store.gitDir, "HEAD") },
                { path: join(store.gitDir, "index") },
              ],
              (event) => {
                if (event.kind === "failed") {
                  log(event.error);
                  fallback();
                  return;
                }
                clearTimeout(debounce);
                debounce = setTimeout(display, 500);
              },
              withoutAbortSignal(context),
            );
          if (result.ok) watcher = result.value;
          else {
            log(result.error);
            fallback();
          }
        }
        async function stopWatch(context: Context) {
          clearTimeout(debounce);
          clearInterval(polling);
          polling = undefined;
          const active = watcher;
          watcher = undefined;
          await active?.stop(context);
        }
        let start: Promise<Snapshot | undefined> | undefined;
        let ready: Promise<void> | undefined;
        let token = 0;
        async function refresh(context: Context, tree?: string) {
          if (!store) return;
          const current = tree ?? (await store.snapshot()).tree;
          const revision = state.revision + (currentTree === current ? 0 : 1);
          currentTree = current;
          const rows = (await files.page(query(Files), 100_000, context)).items;
          const groups = new Map<string, string[]>();
          for (const row of rows)
            groups.set(row.base_tree, [
              ...(groups.get(row.base_tree) ?? []),
              row.path,
            ]);
          const changes: FileChange[] = [];
          for (const [base, paths] of groups)
            changes.push(...(await changedFiles(store, base, current, paths)));
          const all = (
            await steps.page(
              query(Steps).orderBy((r) => r.entry),
              100_000,
              context,
            )
          ).items;
          const recorded = (
            await stepFiles.page(query(StepFiles), 100_000, context)
          ).items;
          state = {
            repo: await store.repo(),
            revision,
            changes,
            steps: all
              .sort((a, b) => Number(a.entry) - Number(b.entry))
              .map((row) => {
                const listed = recorded
                  .filter((f) => f.entry === row.entry)
                  .map(
                    (f): FileChange => ({
                      path: f.path,
                      status:
                        f.status === "A"
                          ? "added"
                          : f.status === "D"
                            ? "deleted"
                            : "modified",
                      additions: f.additions,
                      deletions: f.deletions,
                      binary: f.binary,
                    }),
                  );
                return {
                  entry: row.entry,
                  turn: row.turn,
                  untracked: row.untracked,
                  files: listed.slice(0, 200),
                  more: Math.max(0, listed.length - 200),
                };
              }),
          };
          publish();
        }
        const initialized = serial(async () => {
          store = await openSnapshotStore({
            cwd: init.meta.cwd,
            home: init.home,
            id: init.conversation,
          });
          state = { ...state, repo: (await store?.repo()) ?? null };
          publish();
        });
        async function begin(context: Context) {
          await initialized;
          if (round) return;
          if (!store) {
            store = await openSnapshotStore({
              cwd: init.meta.cwd,
              home: init.home,
              id: init.conversation,
            });
            if (!store) return;
            state = { ...state, repo: await store.repo() };
            publish();
            await watch(context);
          }
          const saved = await pending.get({ id: "current" }, context);
          if (saved?.round) return;
          const current = ++token;
          start = serial(async () => {
            const snapshot = await store?.snapshot();
            if (snapshot && current === token)
              await self.tx(
                (tx) =>
                  tx.put(pending, {
                    id: "current",
                    ...snapshot,
                    head: snapshot.head ?? "",
                    round: false,
                  }),
                context,
              );
            return snapshot;
          }).catch((error) => {
            log(error);
            return undefined;
          });
        }
        async function viewFiles(view: ChangesView, context: Context) {
          if (!store) return [];
          if (view.kind === "conversation") {
            const tree = currentTree ?? (await store.snapshot()).tree;
            const rows = (await files.page(query(Files), 100_000, context))
              .items;
            return state.changes.flatMap((change) => {
              const row = rows.find((r) => r.path === change.path);
              return row
                ? [{ change, start: row.base_tree, end: tree, disk: true }]
                : [];
            });
          }
          const rows = (await steps.page(query(Steps), 100_000, context)).items
            .filter((s) =>
              view.kind === "step"
                ? s.entry === view.entry
                : s.turn === view.turn,
            )
            .sort((a, b) => Number(a.entry) - Number(b.entry));
          const first = rows[0],
            last = rows.at(-1);
          if (!first || !last)
            throw domainError("step_not_found", "Changes not found");
          const entries = new Set(rows.map((r) => r.entry));
          const paths = [
            ...new Set(
              (await stepFiles.page(query(StepFiles), 100_000, context)).items
                .filter((f) => entries.has(f.entry))
                .map((f) => f.path),
            ),
          ];
          const start = rows.find((r) => r.start_tree)?.start_tree;
          if (!start) return [];
          return (await changedFiles(store, start, last.end_tree, paths)).map(
            (change) => ({ change, start, end: last.end_tree, disk: false }),
          );
        }
        async function diff(
          path: string,
          view: ChangesView,
          context: Context,
        ): Promise<FileDiff> {
          await checkedPath(init.meta.cwd, path);
          const record = (await viewFiles(view, context)).find(
            (f) => f.change.path === path,
          );
          if (!store || !record)
            throw domainError(
              "file_not_found",
              "File not found in these changes",
            );
          const [old, current] = await Promise.all([
            treeSide(store, record.start, path),
            record.disk
              ? diskSide(init.meta.cwd, path)
              : treeSide(store, record.end, path),
          ]);
          return { path, status: record.change.status, old, new: current };
        }
        return {
          async hold(context: Context) {
            await initialized;
            holders++;
            if (holders === 1) await watch(context);
          },
          async release(context: Context) {
            holders = Math.max(0, holders - 1);
            if (!holders) await stopWatch(context);
          },
          async files() {
            const listing = await listFiles(
              harness().environments.createEnv(init.meta.cwd),
              init.meta.cwd,
            );
            return {
              paths: listing.entries
                .filter((e) => e.kind === "file")
                .map((e) => e.path),
              truncated: listing.truncated,
            };
          },
          async read(path: string) {
            const side = await diskSide(init.meta.cwd, path);
            if (side.kind === "missing")
              throw domainError("file_not_found", "File not found");
            return side;
          },
          diff: (path: string, view: ChangesView, context: Context) =>
            serial(() => diff(path, view, context)),
          diffs: (view: ChangesView, context: Context) =>
            serial(async () => {
              const candidates = await viewFiles(view, context);
              const result: FileDiff[] = [];
              const more: string[] = [];
              let bytes = 0;
              for (let i = 0; i < candidates.length; i += 4) {
                const batch = candidates.slice(i, i + 4);
                if (result.length >= 50 || bytes >= 4 * 1024 * 1024) {
                  more.push(...batch.map((f) => f.change.path));
                  continue;
                }
                const loaded = await Promise.all(
                  batch.map((f) => diff(f.change.path, view, context)),
                );
                for (const file of loaded) {
                  const size = [file.old, file.new].reduce(
                    (n, s) =>
                      n + (s.kind === "text" ? Buffer.byteLength(s.text) : 0),
                    0,
                  );
                  if (result.length >= 50 || bytes + size > 4 * 1024 * 1024)
                    more.push(file.path);
                  else {
                    bytes += size;
                    result.push(file);
                  }
                }
              }
              return {
                files: result,
                more,
                changes: candidates.map((f) => f.change),
              };
            }),
          get state() {
            return state;
          },
          subscribe(fn: () => void) {
            listeners.add(fn);
            return () => listeners.delete(fn);
          },
          begin,
          initialize(context: Context) {
            return serial(() => refresh(context));
          },
          async beforeTool(context: Context) {
            await initialized;
            if (!store) return;
            if (round) {
              await ready;
              return;
            }
            round = true;
            ready = (async () => {
              const saved = await pending.get({ id: "current" }, context);
              if (saved?.round) {
                start = Promise.resolve({
                  tree: saved.tree,
                  head: saved.head || null,
                  at: saved.at,
                });
                return;
              }
              start ??= serial(async () => store?.snapshot()).catch((error) => {
                log(error);
                return undefined;
              });
              const snapshot = await within(start, 5000);
              ++token;
              start = Promise.resolve(snapshot);
              await self.tx(
                (tx) =>
                  snapshot
                    ? tx.put(pending, {
                        id: "current",
                        ...snapshot,
                        head: snapshot.head ?? "",
                        round: true,
                      })
                    : tx.delete(pending, { id: "current" }),
                context,
              );
            })().catch(log);
            await ready;
          },
          async afterTools(entry: string, turn: string, context: Context) {
            if (!store) return;
            try {
              await ready;
              const s = await start;
              await serial(async () => {
                if (!store) return;
                const e = await store.snapshot();
                const changes = s ? await countedFiles(store, s, e) : [];
                if (!s || changes.length) {
                  const repo = await store.repo();
                  await self.tx(async (tx) => {
                    tx.put(steps, {
                      entry,
                      turn,
                      root: repo.root,
                      branch: repo.branch ?? "",
                      start_tree: s?.tree ?? "",
                      start_head: s?.head ?? "",
                      end_tree: e.tree,
                      end_head: e.head ?? "",
                      untracked: !s,
                      at: s?.at ?? e.at,
                    });
                    for (const change of changes) {
                      tx.put(stepFiles, {
                        entry,
                        ...change,
                        status:
                          change.status === "added"
                            ? "A"
                            : change.status === "deleted"
                              ? "D"
                              : "M",
                      });
                      const previous = await tx.get(files, {
                        path: change.path,
                      });
                      tx.put(files, {
                        path: change.path,
                        base_tree: previous?.base_tree ?? s?.tree ?? e.tree,
                        first_entry: previous?.first_entry ?? entry,
                        last_entry: entry,
                      });
                    }
                  }, context);
                  await store.retain(s ? [s, e] : [e]);
                }
                await refresh(context, e.tree);
                await store.maintain();
              });
            } catch (error) {
              log(error);
            } finally {
              ++token;
              start = undefined;
              ready = undefined;
              round = false;
              await self.tx(
                (tx) => tx.delete(pending, { id: "current" }),
                context,
              );
            }
          },
          async close(context: Context) {
            stopped = true;
            ++token;
            await stopWatch(context);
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
              await native.value.begin(withoutAbortSignal(ctx)).catch(log);
              return undefined;
            },
            afterTools: async (assistant, _results, api, ctx) => {
              try {
                const live = await api.snapshot(
                  LiveDoc,
                  api.conversationId,
                  ctx,
                );
                await native.value.afterTools(
                  String(assistant),
                  String(live?.run?.first ?? assistant),
                  withoutAbortSignal(ctx),
                );
              } catch (error) {
                log(error);
              }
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
    self.onLive((ctx) => native.value.initialize(ctx));
    const state = followNative(
      self,
      (changed) => native.value.subscribe(changed),
      () => native.value.state,
    );
    return {
      repo: self.derive([state], ([s]) => s.repo),
      revision: self.derive([state], ([s]) => s.revision),
      changes: self.derive([state], ([s]) => s.changes),
      steps: self.derive([state], ([s]) => s.steps),
      files: async () => native.value.files(),
      read: async ({ path }) => native.value.read(path),
      diff: async ({ path, view }, ctx) => native.value.diff(path, view, ctx),
      diffs: async ({ view }, ctx) => native.value.diffs(view, ctx),
      hold: async (_, ctx) => {
        await native.value.hold(withoutAbortSignal(ctx));
        return null;
      },
      releaseHolder: async (_, ctx) => {
        await native.value.release(ctx);
        return null;
      },
      begin: async (_, ctx) => {
        await native.value.begin(withoutAbortSignal(ctx));
        return null;
      },
      beforeTool: async (_, ctx) => {
        await native.value.beforeTool(withoutAbortSignal(ctx));
        return null;
      },
      afterTools: async ({ entry, turn }, ctx) => {
        await native.value.afterTools(entry, turn, withoutAbortSignal(ctx));
        return null;
      },
    };
  });
  host.serve(ConversationFiles, (_, principal, self) => {
    requireOwner(principal);
    const data = self.get(FilesData, {});
    self.open(
      async (ctx) => {
        await data.hold({}, withoutAbortSignal(ctx));
        return null;
      },
      async (_, _reason, ctx) => {
        await data.releaseHolder({}, ctx);
      },
    );
    return {
      variant: "owner",
      members: {
        repo: data.repo,
        revision: data.revision,
        changes: data.changes,
        steps: data.steps,
        ...ownerMethods(data, ["files", "read", "diff", "diffs"]),
      },
    };
  });
});
