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
  obj,
  int,
  type Ctx,
} from "@alex/app/v1";
import { join, privateDirectory } from "@alex/app/v1/node";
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
        // One worker at a time: each scans from its (cleared) cursor, then may stop when idle.
        for (const row of rows) {
          const workers = registry.value.get("default");
          const running =
            workers?.workers.state.value[`conversation|${row.id}`]?.status ===
            "running";
          try {
            const scan = await ctx.get(IndexScan, { conversation: row.id });
            const server = inVariant(scan, "server");
            if (server) await server.scan({}, ctx);
            scan.release();
            // A worker started only for this scan stops now, not after its idle time: one at a time.
            if (!running && workers) await workers.stopIdle(row.id, ctx);
          } catch (error) {
            if (ctx.abortSignal?.aborted) throw error;
            // A deleted conversation, or a worker that fails: the others still re-index.
            console.error("search: rebuild skipped", row.id, error);
          }
          await ctx.state.change((draft) => {
            draft.done++;
          }, ctx);
        }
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
      messages: async ({ match, limit }) => db.value.messages(match, limit),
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
              { query, limit }: { query: string; limit?: number },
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
              // Sidebar order: the catalog's, newest activity first.
              const rows = await allRows(catalog, ctx);
              const titles = new Map(rows.map((row) => [row.id, row.title]));
              const conversations = rows
                .filter((row) =>
                  `${row.title}\n${(row.projectId && names.get(row.projectId)) || ""}`
                    .toLowerCase()
                    .includes(needle),
                )
                .map((row) => row.id);
              const match = ftsQuery(query);
              const found = match
                ? await index.messages(
                    { match, limit: limit ?? MESSAGE_LIMIT },
                    ctx,
                  )
                : { hits: [], more: false };
              return {
                conversations,
                // A hit of a conversation deleted meanwhile is dropped.
                messages: found.hits.flatMap((hit) => {
                  const title = titles.get(hit.conversation);
                  return title === undefined ? [] : [{ ...hit, title }];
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
