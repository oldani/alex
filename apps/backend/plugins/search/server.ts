// Adapted from pi/apps/p2/plugins/search/server.ts (MIT).
// The message index, the workers' feed into it, and owner search.
import {
  defineFacet,
  requireOwner,
  ownerMethods,
  forbidden,
  type Ctx,
  type Reference,
} from "@alex/app/v1";
import { join, privateDirectory } from "@alex/app/v1/node";
import { ServerInfo } from "@alex/app/v1/server";
import { Catalog } from "../conversations/contract.ts";
import { ProjectData } from "../projects/contract.ts";
import { Search, SearchFeed, SearchIndex } from "./contract.ts";
import { MESSAGE_LIMIT, SearchDb } from "./db.ts";
import { ftsQuery } from "./query.ts";

type Summaries = Reference<typeof Catalog>["summaries"]["recent"];
type Scope = Parameters<Summaries["page"]>[0];

/** Search reads only the catalog fields it needs, in the requested scope and newest-first order. */
async function allSummaries(query: Summaries, scope: Scope, ctx: Ctx) {
  const first = await query.page(scope, 500, ctx);
  const rows = [...first.items];
  let after = first.next;
  while (after) {
    const page = await query.page(scope, 500, ctx, { after });
    rows.push(...page.items);
    after = page.next;
  }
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
                mode,
                limit = MESSAGE_LIMIT,
                projects: scope,
              }: {
                query: string;
                mode?: "conversations";
                limit?: number;
                projects?: (string | null)[];
              },
              ctx: Ctx,
            ) => {
              const needle = query.trim().toLowerCase();
              const args = scope === undefined ? {} : { projects: scope };
              const summaries = catalog.summaries.recent;
              if (!needle) {
                const conversations =
                  mode === "conversations"
                    ? (await summaries.page(args, limit, ctx)).items
                    : [];
                return { conversations, messages: [], more: false };
              }
              const names = new Map(
                projects.projects.value.map((project) => [
                  project.id,
                  project.name,
                ]),
              );
              const rows = await allSummaries(summaries, args, ctx);
              const matches = rows.filter((row) =>
                `${row.title}\n${(row.projectId && names.get(row.projectId)) || ""}`
                  .toLowerCase()
                  .includes(needle),
              );
              if (mode === "conversations") {
                // An older exact title should not be hidden by newer partial matches.
                matches.sort(
                  (a, b) =>
                    Number(b.title.toLowerCase() === needle) -
                    Number(a.title.toLowerCase() === needle),
                );
                return {
                  conversations: matches.slice(0, limit),
                  messages: [],
                  more: false,
                };
              }
              const conversations = matches.slice(0, MESSAGE_LIMIT);
              const byId = new Map(rows.map((row) => [row.id, row]));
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
