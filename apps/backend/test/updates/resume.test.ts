import assert from "node:assert/strict";
import test from "node:test";
import type { EntryRecord } from "@earendil-works/pi-durable";
import { workerFixture } from "#support/workers.ts";
import { ctx } from "#support/chord.ts";
import { until } from "#src/app/v1/index.ts";
import { ConversationStatus } from "#plugins/status/contract.ts";

test("a restarted server wakes the conversations that ran, and their runs finish", {
  timeout: 60000,
}, async (t) => {
  const f = await workerFixture({
    idleMs: 300,
    gated: [1],
    responses:
      '[fauxAssistantMessage("Resumed after the restart"),fauxAssistantMessage("Title"),fauxAssistantMessage("Title")]',
  });
  t.after(() => f.close());
  const { conversationId: id } = await f.create();
  const status = await f.client.get(ConversationStatus, {}, ctx);
  if (status.variant !== "owner") throw new Error("Expected owner");
  await until(status.statuses, (s) => !!s[id]?.working, ctx);
  await f.restart([id]);
  // Nothing holds the conversation: the server woke its worker, which stops once its run is done.
  const key = `conversation|${id}`;
  const states = f.server.workers.workers.state;
  await until(states, (s) => s[key]?.status === "running", ctx);
  await f.release();
  await until(states, (s) => s[key] === undefined, ctx);
  const transcript = await f.transcript(id);
  const page = await transcript.entries({ order: "ascending", limit: 50 }, ctx);
  const answers = page.items.flatMap((entry: EntryRecord) =>
    (entry.model ?? []).flatMap((message) =>
      message.role === "assistant" && message.stopReason !== "aborted"
        ? message.content.flatMap((part) =>
            part.type === "text" ? [part.text] : [],
          )
        : [],
    ),
  );
  assert.deepEqual(answers, ["Resumed after the restart"]);
});
