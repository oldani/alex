import assert from "node:assert/strict";
import test from "node:test";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { SCHEMA_VERSION, SearchDb } from "#plugins/search/db.ts";
import { ftsQuery } from "#plugins/search/query.ts";
import type { CatalogRow } from "#plugins/conversations/contract.ts";
import type { ProjectId } from "#src/hosts/identities.ts";
import { Projects } from "#plugins/projects/contract.ts";
import {
  clientOf,
  ctx,
  temporaryHome,
  asConversationId,
  asProjectId,
} from "#support/chord.ts";
import { seedCatalog } from "#support/catalog.ts";
import { readConfig } from "#src/config.ts";
import { createServer } from "#src/server.ts";
import { Search, SearchIndex } from "#plugins/search/contract.ts";

const id = (n: number) =>
  asConversationId(`01900000-0000-7000-8000-${String(n).padStart(12, "0")}`);
function row(n: number, projectId: ProjectId | null): CatalogRow {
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

async function fixture(
  t: test.TestContext,
  rows: CatalogRow[],
  projectName?: string,
) {
  const temp = await temporaryHome();
  let close = async () => {};
  t.after(async () => {
    try {
      await close();
    } finally {
      await temp.close();
    }
  });
  const open = () =>
    createServer(readConfig({ ALEX_HOME: temp.home }), {
      listen: false,
      fetchModelCatalogs: false,
    });
  let projectId = asProjectId("");
  if (projectName) {
    const path = join(temp.home, projectName);
    await mkdir(path);
    const server = await open();
    try {
      const { client } = await clientOf(server.host);
      try {
        const projects = await client.get(Projects, {}, ctx);
        projectId = (await projects.add({ path }, ctx)).id;
      } finally {
        await client.close(ctx);
      }
    } finally {
      await server.close();
    }
  }
  await seedCatalog(
    temp.home,
    rows.map((row) => ({
      ...row,
      cwd: temp.home,
      projectId: row.projectId === null ? "" : projectId,
      requestId: "",
    })),
  );
  const server = await open();
  close = () => server.close();
  const { client } = await clientOf(server.host);
  close = async () => {
    try {
      await client.close(ctx);
    } finally {
      await server.close();
    }
  };
  const index = await server.host.get(SearchIndex, {}, ctx);
  const feed = async (n: number, text: string) => {
    const { epoch } = await index.cursors({ conversation: id(n) }, ctx);
    await index.index(
      {
        conversation: id(n),
        branch: 1,
        epoch,
        messages: [{ entryId: 1, role: "assistant", timestamp: n, text }],
        through: 1,
      },
      ctx,
    );
  };
  const search = await client.get(Search, {}, ctx);
  return { feed, search, projectId };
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
    row(46, asProjectId("p1")),
  ];
  const { feed, search, projectId } = await fixture(t, rows, "Alpha");
  for (let n = 1; n <= 45; n++) await feed(n, "walrus walrus walrus");
  await feed(46, `walrus ${"filler ".repeat(40)}`);
  const all = await search.search({ query: "walrus" }, ctx);
  assert.equal(all.messages.length, 40);
  assert.equal(all.more, true);
  assert.ok(!all.messages.some((hit) => hit.conversation === id(46)));
  const scoped = await search.search(
    { query: "walrus", projects: [projectId] },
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
  const named = await search.search(
    { query: "alpha", projects: [projectId] },
    ctx,
  );
  assert.deepEqual(
    named.conversations.map((each) => each.id),
    [id(46)],
  );
});

test("palette search finds an older exact title before newer partial matches, without message hits", async (t) => {
  const rows = Array.from({ length: 501 }, (_, n) => ({
    ...row(n + 1, null),
    title: n === 500 ? "Straße" : `Straße report ${n + 1}`,
  }));
  const { feed, search } = await fixture(t, rows);
  await feed(501, "Straße");
  const recent = await search.search(
    { mode: "conversations", query: "", limit: 2 },
    ctx,
  );
  assert.deepEqual(
    recent.conversations.map((row) => row.id),
    [id(1), id(2)],
  );
  const exact = await search.search(
    { mode: "conversations", query: "straße", limit: 2 },
    ctx,
  );
  assert.deepEqual(
    exact.conversations.map((row) => row.id),
    [id(501), id(1)],
  );
  assert.deepEqual(exact.messages, []);
});

test("a schema version change drops the index", async (t) => {
  const temp = await temporaryHome();
  t.after(() => temp.close());
  const path = join(temp.home, "search.sqlite");
  const db = new SearchDb(path);
  const message = (entryId: number) => ({
    entryId,
    role: "assistant" as const,
    timestamp: entryId,
    text: "walrus",
  });
  const oldEpoch = db.epoch;
  try {
    db.index("a", 1, oldEpoch, [message(1)], 1);
  } finally {
    db.close();
  }
  const raw = new DatabaseSync(path);
  raw.exec(`PRAGMA user_version=${SCHEMA_VERSION + 1}`);
  raw.close();
  const reopened = new SearchDb(path);
  try {
    assert.notEqual(reopened.epoch, oldEpoch);
    assert.equal(reopened.index("a", 1, oldEpoch, [message(2)], 9), false);
    assert.deepEqual(reopened.cursors("a"), []);
    assert.equal(
      reopened.messages(ftsQuery("walrus") ?? "", ["a"]).hits.length,
      0,
    );
  } finally {
    reopened.close();
  }
});
