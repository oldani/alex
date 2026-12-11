import assert from "node:assert/strict";
import test from "node:test";
import { cp, readFile } from "node:fs/promises";
import { join } from "node:path";
import { uuidv7 } from "@earendil-works/pi-ai";
import { expectGranted, until } from "@alex/app/v1";
import {
  Catalog,
  Conversations,
  ConversationListView,
  ConversationRow,
  CONVERSATIONS_OWNER,
} from "#plugins/conversations/contract.ts";
import { readConfig } from "#src/config.ts";
import { openPlugins, PLUGINS_DIRECTORY } from "#src/hosts/plugins.ts";
import { Updates } from "#src/app/v1/server.ts";
import { createServer } from "#src/server.ts";
import { seedCatalog } from "#support/catalog.ts";
import {
  clientOf,
  ctx,
  temporaryHome,
  asConversationId,
  asProjectId,
} from "#support/chord.ts";
import { writeUntilMarked } from "#support/updates.ts";

const id = (n: number) =>
  asConversationId(`01900000-0000-7000-8000-${String(n).padStart(12, "0")}`);

test("the sidebar pages a scoped catalog live, independently of the selected conversation", async (t) => {
  const temp = await temporaryHome();
  let close = async () => {};
  t.after(async () => {
    try {
      await close();
    } finally {
      await temp.close();
    }
  });
  await seedCatalog(
    temp.home,
    Array.from({ length: 505 }, (_, i) => ({
      id: id(i),
      title: `Conversation ${i}`,
      titleSource: "auto",
      model: { provider: "faux", modelId: "faux-1" },
      thinking: "off",
      cwd: temp.home,
      projectId: i % 9 === 0 ? asProjectId("project") : "",
      scratch: false,
      settled: i === 0,
      // Ties must have a stable order across the page boundary.
      createdAt: 1,
      updatedAt: 1,
      requestId: "",
      readThrough: 0,
      lastAnswer: 0,
    })),
  );
  const pluginRoot = join(temp.home, "plugins");
  await cp(PLUGINS_DIRECTORY, pluginRoot, { recursive: true });
  const server = await createServer(
    readConfig({
      ALEX_HOME: temp.home,
      ALEX_WEB_DIST: join(temp.home, "dist"),
    }),
    {
      listen: false,
      fetchModelCatalogs: false,
      plugins: openPlugins(pluginRoot, { base: [] }),
      updates: {
        checkout: temp.home,
        commands: {
          typecheck: async () => ({ ok: true, output: "" }),
          buildWeb: async () => {
            throw new Error("No web build expected");
          },
        },
      },
    },
  );
  close = () => server.close();
  const { client } = await clientOf(server.host);
  let unfollow = async () => {};
  close = async () => {
    try {
      await unfollow();
      await client.close(ctx);
    } finally {
      await server.close();
    }
  };
  const view = uuidv7();
  const sidebar = await client.get(
    ConversationListView,
    { view, scope: "[]" },
    ctx,
  );
  const scoped = await client.get(
    ConversationListView,
    { view, scope: '["project"]' },
    ctx,
  );
  const otherTab = await client.get(
    ConversationListView,
    { view: uuidv7(), scope: "[]" },
    ctx,
  );
  const oldest = await client.get(ConversationRow, { id: id(0) }, ctx);
  // A sidebar list runs only while followed: each view is followed for the test's life.
  const following = await Promise.all(
    [sidebar, scoped, otherTab].map((view) => view.list.watch(ctx)),
  );
  unfollow = async () => {
    await Promise.all(following.map((watch) => watch.stop()));
  };

  assert.equal(oldest.row.value?.id, id(0));
  assert.ok(!sidebar.list.value.rows.some((row) => row.id === id(0)));
  assert.equal(sidebar.list.value.rows.length, 50);
  assert.equal(sidebar.list.value.moreAfter, true);
  assert.ok(scoped.list.value.rows.every((row) => row.projectId === "project"));
  await scoped.loadOlder(ctx);
  await until(scoped.list, (page) => !page.moreAfter, ctx);
  assert.equal(scoped.list.value.rows.length, 57);
  assert.equal(sidebar.list.value.rows.length, 50);

  const first = sidebar.list.value.rows.map((row) => row.id);
  await sidebar.loadOlder(ctx);
  const secondPage = await until(
    sidebar.list,
    (page) => page.rows.length === 100,
    ctx,
  );
  const full = secondPage.rows.map((row) => row.id);
  assert.deepEqual(
    full,
    Array.from({ length: 100 }, (_, index) => id(504 - index)),
  );
  assert.equal(otherTab.list.value.rows.length, 50);

  const moved = full.at(-1);
  assert.ok(moved);
  await server.host.root(async (ctx) => {
    const data = await ctx.get(Catalog, {});
    await data.report(
      { id: moved, generation: 0, change: { updatedAt: 2 } },
      ctx,
    );
  }, ctx);
  const reordered = await until(
    sidebar.list,
    (page) => page.rows[0]?.id === moved,
    ctx,
  );
  assert.deepEqual(
    reordered.rows.map((row) => row.id),
    [moved, ...full.slice(0, -1)],
  );

  // Rebuilding the sidebar's server facet keeps the bookmarks of the live list.
  const source = join(pluginRoot, "conversations/server.ts");
  const code = await readFile(source, "utf8");
  const reload = code.replace(
    "...rest, projectId:",
    '...rest, title: "Reloaded: " + rest.title, projectId:',
  );
  assert.notEqual(reload, code);
  await writeUntilMarked(
    source,
    (attempt) => `${reload}\n// Reload ${attempt}\n`,
    () => server.plugins.state.value.dirty.includes("conversations"),
  );
  const updates = (await server.host.registry(Updates, ctx)).value.get(
    "default",
  );
  assert.ok(updates);
  assert.equal((await updates.apply(ctx)).kind, "applied");
  const reloaded = await until(
    sidebar.list,
    (page) => page.rows[0]?.title.startsWith("Reloaded:") === true,
    ctx,
  );
  assert.deepEqual(
    reloaded.rows.map((row) => row.id),
    reordered.rows.map((row) => row.id),
  );
  assert.deepEqual(
    otherTab.list.value.rows.map((row) => row.id),
    [moved, ...first],
  );

  const commands = expectGranted(
    await client.get(Conversations, {}, ctx),
    ...CONVERSATIONS_OWNER,
  );
  assert.deepEqual(await commands.deleteSettled({}, ctx), { deleted: 1 });
  await until(oldest.row, (row) => row === null, ctx);
  while (sidebar.list.value.moreAfter) {
    const count = sidebar.list.value.rows.length;
    await sidebar.loadOlder(ctx);
    await until(
      sidebar.list,
      (page) => !page.moreAfter || page.rows.length > count,
      ctx,
    );
  }
  const all = sidebar.list.value.rows.map((row) => row.id);
  assert.deepEqual(
    [...all].sort(),
    Array.from({ length: 504 }, (_, index) => id(index + 1)),
  );
  assert.deepEqual(server.workers.workers.state.value, {});
});
