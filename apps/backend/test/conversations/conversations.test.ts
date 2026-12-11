import assert from "node:assert/strict";
import test from "node:test";
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { Projects } from "#plugins/projects/contract.ts";
import { createServer } from "#src/server.ts";
import { readConfig } from "#src/config.ts";
import {
  temporaryHome,
  clientOf,
  ctx,
  conversationId,
} from "#support/chord.ts";
import {
  ConversationListView,
  Conversations,
} from "#plugins/conversations/contract.ts";
import { ConversationStatus, STATUS_OWNER } from "#plugins/status/contract.ts";
import { until, expectGranted } from "@alex/app/v1";
import { uuidv7 } from "@earendil-works/pi-ai";
import { workerFixture } from "#support/workers.ts";
import { Chat } from "#plugins/chat/contract.ts";
test("catalog and status reads do not start workers", async (t) => {
  const temp = await temporaryHome();
  const server = await createServer(readConfig({ ALEX_HOME: temp.home }), {
    listen: false,
    lock: false,
    fetchModelCatalogs: false,
  });
  const { client } = await clientOf(server.host);
  let unfollow = async () => {};
  t.after(async () => {
    await unfollow();
    await client.close(ctx);
    await server.close();
    await temp.close();
  });
  const sidebar = await client.get(
    ConversationListView,
    { view: uuidv7(), scope: "[]" },
    ctx,
  );
  const following = await sidebar.list.watch(ctx);
  unfollow = async () => {
    await following.stop();
  };
  assert.deepEqual(sidebar.list.value, { rows: [], moreAfter: false });
  expectGranted(await client.get(ConversationStatus, {}, ctx), ...STATUS_OWNER);
  assert.deepEqual(server.workers.workers.state.value, {});
});
test("the catalog's start removes worker and scratch folders without a row", async (t) => {
  const temp = await temporaryHome();
  const orphans = ["workers/conversation", "scratch"].map((dir) =>
    join(temp.home, dir, uuidv7()),
  );
  for (const dir of orphans) await mkdir(dir, { recursive: true });
  const server = await createServer(readConfig({ ALEX_HOME: temp.home }), {
    listen: false,
    lock: false,
    fetchModelCatalogs: false,
  });
  const { client } = await clientOf(server.host);
  t.after(async () => {
    await client.close(ctx);
    await server.close();
    await temp.close();
  });
  await client.get(Conversations, {}, ctx);
  for (const dir of orphans)
    for (let tries = 0; ; tries++) {
      if (
        await access(dir).then(
          () => false,
          () => true,
        )
      )
        break;
      if (tries > 100) assert.fail(`${dir} was kept`);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
});
test("client-chosen IDs: a retried create is idempotent, another request is refused, a hold waits for the row", async (t) => {
  const f = await workerFixture();
  t.after(() => f.close());
  const id = conversationId();
  // The page holds the conversation beside its create: the worker's start waits for the row.
  const early = f.client.hold(Chat, { conversation: id }, ctx);
  t.after(() => early.release());
  const input = {
    id,
    projectId: null,
    model: { provider: "faux", modelId: "faux-1" },
    thinking: "off" as const,
    content: "Only once",
    requestId: "first",
  };

  // Overlapping identical creates (a retry while the first is still running) share one outcome.
  const [first, second] = await Promise.all([
    f.list.create(input, ctx),
    f.list.create(input, ctx),
  ]);
  assert.deepEqual(first, second);
  assert.equal(first.conversationId, id);
  // A retry after the answer was lost answers the same row and submission.
  assert.deepEqual(await f.list.create(input, ctx), first);
  assert.equal(
    f.sidebar.list.value.rows.filter((row) => row.id === id).length,
    1,
  );
  await assert.rejects(
    f.list.create({ ...input, requestId: "second" }, ctx),
    /already in use/,
  );
  await until(early.state, (s) => s.kind === "live", ctx);
  const transcript = await f.transcript(id);
  const view = await until(
    transcript.view,
    (v) => v.entries.some((e) => e.model?.some((m) => m.role === "assistant")),
    ctx,
  );
  const users = view.entries.filter((e) =>
    e.model?.some((m) => m.role === "user"),
  );
  assert.equal(users.length, 1);
  await early.stop({}, ctx);
});
test("a new conversation is working from the moment its row appears", async (t) => {
  const f = await workerFixture({ gated: true });
  t.after(() => f.close());
  const status = expectGranted(
    await f.client.get(ConversationStatus, {}, ctx),
    ...STATUS_OWNER,
  );
  const statuses = await status.statuses.watch(ctx);
  statuses.start(async () => {});
  const id = conversationId();
  // Whether the conversation was working each time the sidebar showed its row.
  const seen: boolean[] = [];
  const rows = await f.sidebar.list.watch(ctx);
  rows.start(async (call) => {
    if (call.kind !== "value") return;
    if (f.sidebar.list.value.rows.some((row) => row.id === id))
      seen.push(!!status.statuses.value[id]?.working);
  });
  t.after(() => Promise.all([rows.stop(), statuses.stop()]));
  await f.list.create(
    {
      id,
      projectId: null,
      model: { provider: "faux", modelId: "faux-1" },
      thinking: "off",
      content: "Hello",
      requestId: "first",
    },
    ctx,
  );
  await until(status.statuses, (s) => !!s[id]?.working, ctx);
  assert.ok(seen.length > 0);
  assert.deepEqual(
    seen.filter((working) => !working),
    [],
  );
  await f.release();
});
test("an answer marks a conversation unread until markRead reaches it", async (t) => {
  const f = await workerFixture();
  t.after(() => f.close());
  const { conversationId: id, chat } = await f.create();
  const row = await until(
    f.sidebar.list,
    ({ rows }) => (rows.find((r) => r.id === id)?.lastAnswer ?? 0) > 0,
    ctx,
  );
  const answered = row.rows.find((r) => r.id === id);
  assert.ok(answered && answered.lastAnswer > answered.readThrough);
  await f.list.markRead({ id, through: answered.lastAnswer }, ctx);
  const read = f.sidebar.list.value.rows.find((r) => r.id === id);
  assert.equal(read?.readThrough, answered.lastAnswer);
  // Never moves back.
  await f.list.markRead({ id, through: 1 }, ctx);
  assert.equal(
    f.sidebar.list.value.rows.find((r) => r.id === id)?.readThrough,
    answered.lastAnswer,
  );
  await chat.stop({}, ctx);
});
test("bulk deletion removes settled chats and scratch data, but leaves reopened chats and project files", async (t) => {
  const f = await workerFixture({ tokensPerSecond: 0 });
  t.after(() => f.close());
  const path = join(f.home, "project");
  await mkdir(path);
  const source = join(path, "source.txt");
  await writeFile(source, "Keep this");
  const projects = await f.client.get(Projects, {}, ctx);
  const project = await projects.add({ path }, ctx);
  const scratch = await f.create("Scratch conversation");
  const inProject = await f.create("Project conversation", {
    projectId: project.id,
  });
  const reopened = await f.create("Reopened conversation");

  for (const { chat, transcript } of [scratch, inProject, reopened]) {
    await until(
      transcript.view,
      (v) =>
        !v.docs["pi.live"]?.run &&
        v.entries.some((e) => e.model?.some((m) => m.role === "assistant")),
      ctx,
    );
    await chat.configure({ settled: true }, ctx);
  }
  await reopened.chat.configure({ settled: false }, ctx);
  const scratchPath = join(f.home, "scratch", scratch.conversationId);
  await writeFile(join(scratchPath, "scratch.txt"), "Discard this");
  assert.deepEqual(await f.list.deleteSettled({}, ctx), { deleted: 2 });
  for (const { conversationId: id } of [scratch, inProject]) {
    await assert.rejects(f.list.get({ id }, ctx), /not found/i);
    await assert.rejects(access(join(f.home, "workers", "conversation", id)), {
      code: "ENOENT",
    });
  }
  await assert.rejects(access(scratchPath), { code: "ENOENT" });
  assert.equal(await readFile(source, "utf8"), "Keep this");
  assert.equal(
    (await f.list.get({ id: reopened.conversationId }, ctx)).settled,
    false,
  );
  assert.deepEqual(await f.list.deleteSettled({}, ctx), { deleted: 0 });
});
