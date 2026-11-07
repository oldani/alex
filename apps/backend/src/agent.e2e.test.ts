import assert from "node:assert/strict";
import test from "node:test";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { applyImmutable } from "@earendil-works/chord/delta";
import type { ServerMessage, ConversationSummary } from "@alex/protocol";
import { testApp } from "./testing/test-app.js";
import {
  createConversation,
  listConversations,
  submitInput,
  watchConversation,
} from "./agent/index.js";

async function until(check: () => boolean) {
  const deadline = Date.now() + 8000;
  while (!check()) {
    if (Date.now() > deadline)
      throw new Error("Timed out waiting for socket state");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}
test("faux turn converges over WebSocket, flips status, and survives restart", {
  timeout: 15000,
}, async (t) => {
  const fixture = await testApp();
  let reopened: Awaited<ReturnType<typeof testApp>> | undefined;
  t.after(async () => {
    await reopened?.cleanup();
    await fixture.cleanup();
  });
  const { app, home } = fixture;
  const conversation = await createConversation(app.agent, {
    cwd: home,
    meta: {
      title: "First chat",
      projectId: null,
      scratch: false,
      settled: false,
      deletedAt: null,
      createdAt: Date.now(),
    },
    model: { provider: "faux", modelId: "faux-1" },
  });
  const ws = await app.injectWS("/api/socket", {
    headers: { host: "localhost", origin: "http://localhost" },
  });
  let replica:
    | ReturnType<
        typeof applyImmutable<{ entries: { kind: string }[]; docs: object }>
      >
    | undefined;
  const statuses: string[] = [];
  let batches = 0;
  ws.on("message", (data) => {
    const message: ServerMessage = JSON.parse(data.toString());
    if (message.t === "error") assert.fail(message.error.message);
    if (message.t === "value" && message.id === "list") {
      const rows = message.value as ConversationSummary[];
      const row = rows.find((row) => row.id === conversation.id);
      if (row) statuses.push(row.status);
    }
    if (
      (message.t === "value" || message.t === "ops") &&
      message.id === "chat"
    ) {
      replica =
        message.t === "value"
          ? (message.value as NonNullable<typeof replica>)
          : applyImmutable(replica, message.ops);
      if (message.t === "ops") batches++;
    }
  });
  ws.send(
    JSON.stringify({
      t: "sub",
      id: "chat",
      topic: { kind: "conversation", conversationId: conversation.id },
    }),
  );
  ws.send(
    JSON.stringify({ t: "sub", id: "list", topic: { kind: "conversations" } }),
  );
  await until(() => replica !== undefined && statuses.length > 0);
  const result = await submitInput(app.agent, conversation.id, "hello");
  assert.equal(result.status, "done");
  await until(
    () =>
      statuses.includes("working") &&
      statuses.at(-1) === "waiting" &&
      !!replica?.entries.some((e) => e.kind === "pi.assistant"),
  );
  assert.ok(batches > 0);
  const fresh = await watchConversation(app.agent, conversation.id);
  await until(
    () => JSON.stringify(replica?.docs) === JSON.stringify(fresh.value.docs),
  );
  assert.ok(
    fresh.value.entries.some((entry) =>
      entry.model?.some(
        (message) =>
          message.role === "assistant" &&
          message.content.some(
            (block) => block.type === "text" && block.text === "world",
          ),
      ),
    ),
  );
  assert.deepEqual(replica?.entries, fresh.value.entries);
  assert.deepEqual(replica?.docs, fresh.value.docs);
  await fresh.stop();
  ws.terminate();
  await app.close();
  assert.equal((await stat(join(home, "durable.sqlite"))).mode & 0o777, 0o600);
  reopened = await testApp({ home });
  assert.equal(listConversations(reopened.app.agent)[0]?.title, "First chat");
  const again = await reopened.app.injectWS("/api/socket", {
    headers: { host: "localhost", origin: "http://localhost" },
  });
  const initial = new Promise<ServerMessage>((resolve) =>
    again.once("message", (data) => resolve(JSON.parse(data.toString()))),
  );
  again.send(
    JSON.stringify({
      t: "sub",
      id: "chat",
      topic: { kind: "conversation", conversationId: conversation.id },
    }),
  );
  const message = await initial;
  assert.equal(message.t, "value");
  if (message.t === "value") {
    const value = message.value as NonNullable<typeof replica>;
    assert.ok(value.entries.some((e) => e.kind === "pi.user"));
    assert.ok(value.entries.some((e) => e.kind === "pi.assistant"));
  }
  again.terminate();
});
