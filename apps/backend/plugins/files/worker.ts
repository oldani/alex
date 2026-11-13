import { defineFacet, requireOwner, followNative, query } from "@alex/app/v1";
import { withoutAbortSignal } from "@alex/app/v1/node";
import { Extensions, workerOf } from "@alex/app/v1/worker";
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
    const worker = workerOf(self);
    const steps = self.table(Steps),
      stepFiles = self.table(StepFiles),
      files = self.table(Files),
      pending = self.table(Pending);
    const native = self.open(
      async () => {
        const { init } = worker();
        let store: Awaited<ReturnType<typeof openSnapshotStore>> = null;
        let state: { repo: Repo; changes: FileChange[]; steps: Step[] } = {
          repo: null,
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
        let round = false;
        let start: Promise<Snapshot | undefined> | undefined;
        let ready: Promise<void> | undefined;
        let token = 0;
        async function refresh(context: Context, tree?: string) {
          if (!store) return;
          const current = tree ?? (await store.snapshot()).tree;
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
        return {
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
          async close() {
            ++token;
            await queue;
          },
        };
      },
      (n) => n.close(),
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
      changes: self.derive([state], ([s]) => s.changes),
      steps: self.derive([state], ([s]) => s.steps),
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
    return {
      variant: "owner",
      members: { repo: data.repo, changes: data.changes, steps: data.steps },
    };
  });
});
