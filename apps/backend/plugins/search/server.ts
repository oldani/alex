// Adapted from pi/apps/p2/plugins/search/server.ts (MIT).
// The message index, the workers' feed into it, owner search, and the rebuild job.
import {
  defineFacet,
  defineJob,
  defineState,
  requireOwner,
  ownerMethods,
  forbidden,
  inVariant,
  signalOf,
  until,
  obj,
  int,
  type Ctx,
} from "@alex/app/v1";
import { join, privateDirectory, withAbortSignal } from "@alex/app/v1/node";
import { ServerInfo, ConversationWorkers } from "@alex/app/v1/server";
import { Catalog, type CatalogRow } from "../conversations/contract.ts";
import { ProjectData } from "../projects/contract.ts";
import {
  IndexScan,
  Search,
  SearchFeed,
  SearchIndex,
  type RebuildProgress,
} from "./contract.ts";
import { MESSAGE_LIMIT, SearchDb } from "./db.ts";
import { ftsQuery } from "./query.ts";

const Progress = defineState("alex.search.rebuild", {
  schema: obj({ done: int(), total: int() }),
  version: 1,
  persist: true,
  initial: () => ({ done: 0, total: 0 }),
  checkpointWhen: () => true,
});

/** Clears the index and scans every conversation in turn; a restart reruns it from the start. */
const RebuildJob = defineJob("alex.search.rebuild", {
  version: 1,
  args: obj({}),
  result: obj({}),
  state: Progress,
  concurrency: 1,
  persist: { resume: "rerun" },
});

/** How long a rebuild waits for a worker it started to stop before scanning the next conversation. */
const IDLE_WAIT_MS = 10_000;

/** Every catalog row, newest first: the live list, then older pages. */
async function allRows(
  catalog: { list: { value: readonly CatalogRow[] } } & {
    page(
      args: { after?: string },
      ctx: Ctx,
    ): Promise<{ items: readonly CatalogRow[]; next?: string }>;
  },
  ctx: Ctx,
) {
  const rows = [...catalog.list.value];
  if (rows.length < 500) return rows;
  rows.length = 0;
  let after: string | undefined;
  do {
    const page = await catalog.page(after ? { after } : {}, ctx);
    rows.push(...page.items);
    after = page.next;
  } while (after);
  return rows;
}

export default defineFacet((host) => {
  host.serve(SearchIndex, (_, self) => {
    const info = self.get(ServerInfo, {});
    const registry = self.registry(ConversationWorkers);
    const db = self.open(
      async () => {
        const dir = join(info.home.value, "server");
        await privateDirectory(dir);
        return new SearchDb(join(dir, "search.sqlite"));
      },
      (value) => value.close(),
    );
    const rebuilds = self.job(RebuildJob, {
      run: async (_args, ctx) => {
        db.value.clear();
        // Catalog needs this object (delete forgets): it is reached per use, never declared.
        const catalog = await ctx.get(Catalog, {});
        const rows = await allRows(catalog, ctx);
        await ctx.state.change((draft) => {
          draft.done = 0;
          draft.total = rows.length;
        }, ctx);
        const workers = registry.value.get("default");
        const scanAll = async () => {
          for (const row of rows) {
            const key = `conversation|${row.id}`;
            const started = !workers?.workers.state.value[key];
            try {
              const scan = await ctx.get(IndexScan, { conversation: row.id });
              try {
                const server = inVariant(scan, "server");
                if (server) await server.scan({}, ctx);
              } finally {
                scan.release();
              }
              // One at a time: a worker started for this scan stops (idle) before the next starts. One in use stays;
              // the rebuild moves on after a while.
              if (started && workers)
                await until(
                  workers.workers.state,
                  (states) => !states[key],
                  withAbortSignal(
                    AbortSignal.any([
                      signalOf(ctx),
                      AbortSignal.timeout(IDLE_WAIT_MS),
                    ]),
                    ctx,
                  ),
                ).catch(() => {
                  if (ctx.abortSignal?.aborted) throw ctx.abortSignal.reason;
                });
            } catch (error) {
              if (ctx.abortSignal?.aborted) throw error;
              // A deleted conversation, or a worker that fails: the others still re-index.
              console.error("search: rebuild skipped", row.id, error);
            }
            await ctx.state.change((draft) => {
              draft.done++;
            }, ctx);
          }
        };
        // Workers this scan starts stop soon after, through Chord's idle check: a worker in use is never stopped.
        if (workers) await workers.whileBriefIdle(scanAll);
        else await scanAll();
        return {};
      },
    });
    return {
      rebuild: self.derive([rebuilds.running], ([running]): RebuildProgress => {
        const run = running[0];
        if (!run) return null;
        return "state" in run
          ? { done: run.state.done, total: run.state.total }
          : { done: 0, total: 0 };
      }),
      cursor: async ({ conversation }) => ({
        through: db.value.cursor(conversation),
        epoch: db.value.epoch,
      }),
      index: async ({ conversation, epoch, messages, through }) => ({
        accepted: db.value.index(conversation, epoch, messages, through),
      }),
      forget: async ({ conversation }) => {
        db.value.forget(conversation);
        return null;
      },
      messages: async ({ match, conversations, limit }) =>
        db.value.messages(match, conversations, limit),
      startRebuild: async (_args, ctx) => {
        await rebuilds.start({}, ctx, { key: "rebuild" });
        return null;
      },
    };
  });

  host.serve(SearchFeed, (_, principal, self) => {
    // Only a conversation's own worker feeds it; the conversation comes from the principal, never from arguments.
    if (principal.kind !== "worker")
      throw forbidden("The search feed is for conversation workers");
    const { conversation } = principal;
    const index = self.get(SearchIndex, {});
    return {
      variant: "worker",
      members: {
        cursor: (_args, ctx) => index.cursor({ conversation }, ctx),
        index: (batch, ctx) => index.index({ conversation, ...batch }, ctx),
      },
    };
  });

  host.serve(Search, (_, principal, self) => {
    requireOwner(principal);
    const index = self.get(SearchIndex, {});
    const catalog = self.get(Catalog, {});
    const projects = self.get(ProjectData, {});
    return {
      variant: "owner",
      members: {
        rebuilding: index.rebuild,
        ...ownerMethods(
          {
            rebuild: (_args: object, ctx: Ctx) => index.startRebuild({}, ctx),
            search: async (
              {
                query,
                limit = MESSAGE_LIMIT,
                projects: scope,
              }: {
                query: string;
                limit?: number;
                projects?: (string | null)[];
              },
              ctx: Ctx,
            ) => {
              const needle = query.trim().toLowerCase();
              if (!needle)
                return { conversations: [], messages: [], more: false };
              const names = new Map(
                projects.projects.value.map((project) => [
                  project.id,
                  project.name,
                ]),
              );
              // Every row in scope, in sidebar order (newest activity first): the scope applies before any limit.
              const wanted = scope && new Set(scope);
              const rows = (await allRows(catalog, ctx)).filter(
                (row) => !wanted || wanted.has(row.projectId),
              );
              const byId = new Map(rows.map((row) => [row.id, row]));
              const summary = (row: CatalogRow) => ({
                id: row.id,
                title: row.title,
                projectId: row.projectId,
              });
              const conversations = rows
                .filter((row) =>
                  `${row.title}\n${(row.projectId && names.get(row.projectId)) || ""}`
                    .toLowerCase()
                    .includes(needle),
                )
                .slice(0, MESSAGE_LIMIT)
                .map(summary);
              const match = ftsQuery(query);
              const found = match
                ? await index.messages(
                    { match, conversations: [...byId.keys()], limit },
                    ctx,
                  )
                : { hits: [], more: false };
              return {
                conversations,
                messages: found.hits.flatMap((hit) => {
                  const row = byId.get(hit.conversation);
                  return row
                    ? [{ ...hit, title: row.title, projectId: row.projectId }]
                    : [];
                }),
                more: found.more,
              };
            },
          },
          ["rebuild", "search"],
        ),
      },
    };
  });
});
