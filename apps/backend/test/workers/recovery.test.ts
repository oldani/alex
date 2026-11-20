import { uuidv7 } from "@earendil-works/pi-ai";
import assert from "node:assert/strict";
import test from "node:test";
import { stat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { workerFixture } from "#support/workers.ts";
import { ctx } from "#support/chord.ts";
import { until } from "#src/app/v1/index.ts";
import { Conversations } from "#plugins/conversations/contract.ts";
import { ConversationStatus } from "#plugins/status/contract.ts";
test("first-send failure rolls back catalog and scratch; a crashed busy worker resumes", {
  timeout: 40000,
}, async (t) => {
  const f = await workerFixture({ gated: true });
  t.after(() => f.close());
  await assert.rejects(
    f.list.create(
      {
        id: uuidv7(),
        projectId: null,
        model: { provider: "absent", modelId: "unknown" },
        thinking: "off",
        content: "bad",
        requestId: "bad",
      },
      ctx,
    ),
    /provider|model/i,
  );
  assert.equal(f.sidebar.list.value.rows.length, 0);
  const { conversationId: id, chat, transcript } = await f.create();
  await chat.configure({ title: "Kept through restart" }, ctx);
  await f.server.host.root(
    async (c) => {
      const reports = await c.get(Conversations, {});
      if (reports.variant !== "worker") throw new Error("Worker required");
      await reports.report({ title: "Stale title" }, c);
    },
    ctx,
    { principal: { kind: "worker", conversation: id, generation: 0 } },
  );
  assert.equal(
    f.sidebar.list.value.rows.find((row) => row.id === id)?.title,
    "Kept through restart",
  );
  const states = f.server.workers.workers.state;
  await until(
    states,
    (s) => s[`conversation|${id}`]?.status === "running",
    ctx,
  );
  const old = states.value[`conversation|${id}`];
  assert.ok(old && old.status === "running");
  const status = await f.client.get(ConversationStatus, {}, ctx);
  if (status.variant !== "owner") throw new Error("owner");
  await until(status.statuses, (s) => !!s[id]?.working, ctx);
  process.kill(old.pid, "SIGKILL");
  await until(
    states,
    (s) => {
      const v = s[`conversation|${id}`];
      return v?.status === "running" && v.pid !== old.pid;
    },
    ctx,
  );
  await f.release();
  await until(
    transcript.view,
    (v) => v.entries.some((e) => e.model?.some((m) => m.role === "assistant")),
    ctx,
  );
  assert.ok(f.server.workers.generation(id) >= 2);
  assert.equal(chat.meta.value.title, "Kept through restart");
  // A retried send after the restart is admitted once: its request ID is in Durable's submission.
  const sent = await chat.send(
    { content: "Once", requestId: "retried", whenBusy: "followUp" },
    ctx,
  );
  const current = states.value[`conversation|${id}`];
  assert.ok(current && current.status === "running");
  process.kill(current.pid, "SIGKILL");
  await until(
    states,
    (s) => {
      const v = s[`conversation|${id}`];
      return v?.status === "running" && v.pid !== current.pid;
    },
    ctx,
  );
  await until(chat.state, (s) => s.kind === "live", ctx);
  const again = await chat.send(
    { content: "Once", requestId: "retried", whenBusy: "followUp" },
    ctx,
  );
  assert.equal(again.submissionId, sent.submissionId);
  assert.equal(
    await stat(join(f.home, "durable.sqlite")).catch(() => null),
    null,
  );
  const log = await readFile(
    join(f.home, "logs", `conversation-${id}.log`),
    "utf8",
  );
  assert.ok(!log.includes("routine_failed"), log);
});
