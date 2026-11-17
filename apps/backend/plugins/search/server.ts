// Adapted from pi/apps/p2/plugins/search/server.ts (MIT).
// The message index, the workers' feed into it, and owner search.
import {
  defineFacet,
  requireOwner,
  ownerMethods,
  forbidden,
  type Ctx,
} from "@alex/app/v1";
import { join, privateDirectory } from "@alex/app/v1/node";
import { ServerInfo } from "@alex/app/v1/server";
import { Catalog, type CatalogRow } from "../conversations/contract.ts";
import { ProjectData } from "../projects/contract.ts";
import { Search, SearchFeed, SearchIndex } from "./contract.ts";
import { MESSAGE_LIMIT, SearchDb } from "./db.ts";
import { ftsQuery } from "./query.ts";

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
    const db = self.open(
      async () => {
        const dir = join(info.home.value, "server");
        await privateDirectory(dir);
        return new SearchDb(join(dir, "search.sqlite"));
      },
      (value) => value.close(),
    );
    return {
      cursors: async ({ conversation }) => ({
        epoch: db.value.epoch,
        branches: db.value.cursors(conversation),
      }),
      index: async ({ conversation, branch, epoch, messages, through }) => ({
        accepted: db.value.index(
          conversation,
          branch,
          epoch,
          messages,
          through,
        ),
      }),
      forget: async ({ conversation }) => {
        db.value.forget(conversation);
        return null;
      },
      messages: async ({ match, conversations, limit }) =>
        db.value.messages(match, conversations, limit),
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
        cursors: (_args, ctx) => index.cursors({ conversation }, ctx),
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
        ...ownerMethods(
          {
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
          ["search"],
        ),
      },
    };
  });
});
