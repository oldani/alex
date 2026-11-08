import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import { applyImmutable } from "@earendil-works/chord/delta";
import type { ServerMessage } from "@alex/protocol";
import { testApp, testMeta } from "./testing/test-app.js";
import { createConversation } from "./agent/testing.js";
const headers = { host: "localhost", origin: "http://localhost" };
test("socket errors, duplicate IDs, unsubscribe, and backpressure keep the protocol ordered", {
  timeout: 5000,
}, async (t) => {
  const fixture = await testApp();
  t.after(fixture.cleanup);
  const conversation = await createConversation(fixture.app.agent, {
    cwd: fixture.home,
    meta: testMeta("Socket"),
  });
  const ws = await fixture.app.injectWS("/api/socket", { headers });
  async function exchange(message: unknown): Promise<ServerMessage> {
    const reply = once(ws, "message");
    ws.send(JSON.stringify(message));
    const [data] = await reply;
    return JSON.parse(data.toString());
  }
  const missing = await exchange({
    t: "sub",
    id: "missing",
    topic: { kind: "conversation", conversationId: "999999" },
  });
  assert.equal(missing.t, "error");
  if (missing.t === "error")
    assert.equal(missing.error.code, "conversation_not_found");
  assert.equal(
    (await exchange({ t: "sub", id: "list", topic: { kind: "conversations" } }))
      .t,
    "value",
  );
  const duplicate = await exchange({
    t: "sub",
    id: "list",
    topic: { kind: "conversations" },
  });
  assert.equal(duplicate.t, "error");
  assert.deepEqual(await exchange({ t: "unsub", id: "list" }), {
    t: "end",
    id: "list",
    reason: "stopped",
  });
  const server = [...fixture.app.websocketServer.clients][0];
  assert.ok(server);
  Object.defineProperty(server, "bufferedAmount", {
    value: 1024 * 1024 + 1,
    configurable: true,
  });
  assert.deepEqual(
    await exchange({
      t: "sub",
      id: "slow",
      topic: { kind: "conversation", conversationId: conversation.id },
    }),
    { t: "end", id: "slow", reason: "slow" },
  );
  Object.defineProperty(server, "bufferedAmount", {
    value: 0,
    configurable: true,
  });
  assert.equal(
    (
      await exchange({
        t: "sub",
        id: "slow",
        topic: { kind: "conversation", conversationId: conversation.id },
      })
    ).t,
    "value",
  );
  assert.deepEqual(await exchange({ t: "unsub", id: "slow" }), {
    t: "end",
    id: "slow",
    reason: "stopped",
  });
  assert.deepEqual(await exchange({ t: "ping" }), { t: "pong" });
  ws.terminate();
});

test("silent sockets are closed after 60 seconds", {
  timeout: 5000,
}, async (t) => {
  const fixture = await testApp();
  t.after(async () => {
    t.mock.timers.reset();
    await fixture.cleanup();
  });
  t.mock.timers.enable({ apis: ["Date", "setInterval"] });
  const ws = await fixture.app.injectWS("/api/socket", { headers });
  const server = [...fixture.app.websocketServer.clients][0];
  assert.ok(server);
  const closing = once(ws, "close");
  t.mock.timers.tick(60_000);
  await closing;
});

test("the conversation topic mounts the Alex document and patches its changes", {
  timeout: 5000,
}, async (t) => {
  const fixture = await testApp();
  t.after(fixture.cleanup);
  const conversation = await createConversation(fixture.app.agent, {
    cwd: fixture.home,
    meta: testMeta("Before"),
  });
  const ws = await fixture.app.injectWS("/api/socket", { headers });
  const messages: ServerMessage[] = [];
  ws.on("message", (data) => messages.push(JSON.parse(data.toString())));
  const next = async () => {
    while (!messages.length) await once(ws, "message");
    return messages.shift();
  };
  ws.send(
    JSON.stringify({
      t: "sub",
      id: "chat",
      topic: { kind: "conversation", conversationId: conversation.id },
    }),
  );
  const first = await next();
  assert.ok(first?.t === "value");
  let view = first.value as { docs: Record<string, { title?: string }> };
  assert.equal(view.docs["alex.conversation"]?.title, "Before");
  await fixture.app.conversations.update(conversation.id, { title: "After" });
  const patch = await next();
  assert.ok(patch?.t === "ops");
  view = applyImmutable(view, patch.ops);
  assert.equal(view.docs["alex.conversation"]?.title, "After");
  ws.terminate();
});
