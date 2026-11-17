import assert from "node:assert/strict";
import test from "node:test";
import { defineFacet, constant, serveKeyed } from "@alex/app/v1";
import { ConversationWorkers } from "@alex/app/v1/server";
import { Catalog, type CatalogRow } from "#plugins/conversations/contract.ts";
import { ProjectData } from "#plugins/projects/contract.ts";
import { pluginFixture, clientOf, ctx } from "#support/chord.ts";
import { Search, SearchIndex } from "#plugins/search/contract.ts";

const unused = async () => {
  throw new Error("unused stub method");
};
const id = (n: number) =>
  `01900000-0000-7000-8000-${String(n).padStart(12, "0")}`;
function row(n: number, projectId: string | null): CatalogRow {
  return {
    id: id(n),
    title: `Conversation ${n}`,
    titleSource: "auto",
    projectId,
    cwd: "/tmp",
    scratch: projectId === null,
    model: { provider: "faux", modelId: "faux-1" },
    thinking: "off",
    settled: false,
    createdAt: n,
    updatedAt: 10_000 - n,
    lastAnswer: 0,
    readThrough: 0,
  };
}

/** The search plugin over a stub catalog of `rows` (the live list holds the newest 500, as the real one). */
async function fixture(t: test.TestContext, rows: CatalogRow[]) {
  const f = await pluginFixture("search", {
    stubs: [
      {
        name: "@alex/conversations",
        facet: defineFacet((host) =>
          host.serve(Catalog, () => ({
            list: constant(rows.slice(0, 500)),
            page: async ({ after }: { after?: string }) => {
              const start = after ? Number(after) : 0;
              const items = rows.slice(start, start + 500);
              return start + 500 < rows.length
                ? { items, next: String(start + 500) }
                : { items };
            },
            create: unused,
            rename: unused,
            settle: unused,
            delete: unused,
            markRead: unused,
            retryWorker: unused,
            get: unused,
            meta: unused,
            report: unused,
          })),
        ),
      },
      {
        name: "@alex/projects",
        facet: defineFacet((host) =>
          host.serve(ProjectData, () => ({
            projects: constant([
              {
                id: "p1",
                name: "Alpha",
                path: "/a",
                displayPath: "/a",
                kind: "folder",
                missing: false,
                lastUsedAt: null,
              },
            ]),
            add: unused,
            rename: unused,
            remove: unused,
            touch: unused,
            git: unused,
            branches: unused,
            directories: unused,
            files: unused,
          })),
        ),
      },
      {
        name: "@alex/workers",
        facet: defineFacet((host) => serveKeyed(host, ConversationWorkers)),
      },
    ],
  });
  t.after(() => f.cleanup());
  const index = await f.host.get(SearchIndex, {}, ctx);
  t.after(() => index.release());
  const feed = async (n: number, text: string) => {
    const { epoch } = await index.cursor({ conversation: id(n) }, ctx);
    await index.index(
      {
        conversation: id(n),
        epoch,
        messages: [
          { entryId: 1, branch: 1, role: "assistant", timestamp: n, text },
        ],
        through: 1,
      },
      ctx,
    );
  };
  const { client } = await clientOf(f.host);
  t.after(() => client.close(ctx));
  const search = await client.get(Search, {}, ctx);
  if (search.variant !== "owner") throw new Error("owner");
  return { f, feed, search };
}

test("search covers the whole catalog, not only the newest 500 rows", async (t) => {
  const rows = Array.from({ length: 501 }, (_, n) => row(n + 1, null));
  const { feed, search } = await fixture(t, rows);
  await feed(501, "the narwhal surfaces");
  const results = await search.search({ query: "narwhal" }, ctx);
  assert.deepEqual(
    results.messages.map((hit) => [hit.conversation, hit.title, hit.projectId]),
    [[id(501), "Conversation 501", null]],
  );
  const titled = await search.search({ query: "Conversation 501" }, ctx);
  assert.deepEqual(titled.conversations, [
    { id: id(501), title: "Conversation 501", projectId: null },
  ]);
});

test("the project scope applies before the message limit", async (t) => {
  const rows = [
    ...Array.from({ length: 45 }, (_, n) => row(n + 1, null)),
    row(46, "p1"),
  ];
  const { feed, search } = await fixture(t, rows);
  for (let n = 1; n <= 45; n++) await feed(n, "walrus walrus walrus");
  await feed(46, `walrus ${"filler ".repeat(40)}`);
  const all = await search.search({ query: "walrus" }, ctx);
  assert.equal(all.messages.length, 40);
  assert.equal(all.more, true);
  assert.ok(!all.messages.some((hit) => hit.conversation === id(46)));
  const scoped = await search.search(
    { query: "walrus", projects: ["p1"] },
    ctx,
  );
  assert.deepEqual(
    scoped.messages.map((hit) => hit.conversation),
    [id(46)],
  );
  assert.equal(scoped.more, false);
  // Project names match conversations in scope only.
  const byName = await search.search({ query: "alpha", projects: [null] }, ctx);
  assert.deepEqual(byName.conversations, []);
  const named = await search.search({ query: "alpha", projects: ["p1"] }, ctx);
  assert.deepEqual(
    named.conversations.map((each) => each.id),
    [id(46)],
  );
});
