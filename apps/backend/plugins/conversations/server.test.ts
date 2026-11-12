import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "../../src/server.ts";
import { readConfig } from "../../src/config.ts";
import { temporaryHome, clientOf, ctx } from "../../src/testing/chord.ts";
import { Catalog, Conversations } from "./contract.ts";
import { ConversationStatus } from "../status/contract.ts";
import { until } from "@alex/app/v1";
test("catalog and status reads do not start workers, and owners cannot forge reports", async (t) => {
  const temp = await temporaryHome();
  const server = await createServer(readConfig({ ALEX_HOME: temp.home }), {
    listen: false,
    lock: false,
  });
  const { client } = await clientOf(server.host);
  t.after(async () => {
    await client.close(ctx);
    await server.close();
    await temp.close();
  });
  const list = await client.get(Conversations, {}, ctx);
  assert.equal(list.variant, "owner");
  if (list.variant !== "owner") throw new Error("Wrong variant");
  assert.deepEqual(list.list.value, []);
  const statuses = await client.get(ConversationStatus, {}, ctx);
  assert.equal(statuses.variant, "owner");
  assert.deepEqual(server.workers.workers.state.value, {});
  // An unknown UUID fails start before forking.
  const { Chat } = await import("../chat/contract.ts");
  const hold = client.hold(
    Chat,
    { conversation: "01900000-0000-7000-8000-000000000000" },
    ctx,
  );
  const state = await until(hold.state, (s) => s.kind === "failed", ctx);
  assert.equal(state.kind, "failed");
  assert.equal(
    server.workers.generation("01900000-0000-7000-8000-000000000000"),
    0,
  );
  hold.release();
});
test("client-chosen IDs: a retried create is idempotent, another request is refused, a hold waits for the row", {
  timeout: 30000,
}, async (t) => {
  const { workerFixture } = await import("../../src/testing/workers.ts");
  const { uuidv7 } = await import("@earendil-works/pi-ai");
  const { Chat } = await import("../chat/contract.ts");
  const f = await workerFixture();
  t.after(() => f.close());
  const id = uuidv7();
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
  await new Promise((resolve) => setTimeout(resolve, 200));
  // Overlapping identical creates (a retry while the first is still running) share one outcome.
  const [first, second] = await Promise.all([
    f.list.create(input, ctx),
    f.list.create(input, ctx),
  ]);
  assert.deepEqual(first, second);
  assert.equal(first.conversationId, id);
  // A retry after the answer was lost answers the same row and submission.
  assert.deepEqual(await f.list.create(input, ctx), first);
  assert.equal(f.list.list.value.filter((row) => row.id === id).length, 1);
  await assert.rejects(
    f.list.create({ ...input, requestId: "second" }, ctx),
    /already in use/,
  );
  await until(early.state, (s) => s.kind === "live", ctx);
  if (early.variant !== "owner") throw new Error("owner");
  const view = await until(
    early.view,
    (v) => v.entries.some((e) => e.model?.some((m) => m.role === "assistant")),
    ctx,
  );
  const users = view.entries.filter((e) =>
    e.model?.some((m) => m.role === "user"),
  );
  assert.equal(users.length, 1);
  await early.stop({}, ctx);
});
test("an answer marks a conversation unread until markRead reaches it", {
  timeout: 30000,
}, async (t) => {
  const { workerFixture } = await import("../../src/testing/workers.ts");
  const f = await workerFixture();
  t.after(() => f.close());
  const { conversationId: id, chat } = await f.create();
  const row = await until(
    f.list.list,
    (rows) => (rows.find((r) => r.id === id)?.lastAnswer ?? 0) > 0,
    ctx,
  );
  const answered = row.find((r) => r.id === id);
  assert.ok(answered && answered.lastAnswer > answered.readThrough);
  await f.list.markRead({ id, through: answered.lastAnswer }, ctx);
  const read = f.list.list.value.find((r) => r.id === id);
  assert.equal(read?.readThrough, answered.lastAnswer);
  // Never moves back.
  await f.list.markRead({ id, through: 1 }, ctx);
  assert.equal(
    f.list.list.value.find((r) => r.id === id)?.readThrough,
    answered.lastAnswer,
  );
  await chat.stop({}, ctx);
});
test("a worker start reads an existing row without waiting", {
  timeout: 30000,
}, async (t) => {
  const { workerFixture } = await import("../../src/testing/workers.ts");
  const f = await workerFixture();
  t.after(() => f.close());
  const { conversationId: id, chat } = await f.create();
  await chat.stop({}, ctx);
  const startedAt = Date.now();
  const meta = await f.server.host.root(
    async (c) => (await c.get(Catalog, {})).meta({ id }, c),
    ctx,
  );
  assert.equal(meta.scratch, true);
  assert.ok(Date.now() - startedAt < 1000);
});
