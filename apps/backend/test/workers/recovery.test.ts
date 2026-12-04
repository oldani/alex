import { uuidv7 } from "@earendil-works/pi-ai";
import assert from "node:assert/strict";
import test from "node:test";
import { stat, readFile } from "node:fs/promises";
import { join } from "node:path";
import { workerFixture } from "#support/workers.ts";
import { ctx } from "#support/chord.ts";
import { until, expectGranted } from "#src/app/v1/index.ts";
import { Conversations } from "#plugins/conversations/contract.ts";
import { ConversationStatus, STATUS_OWNER } from "#plugins/status/contract.ts";
test("first-send failure rolls back catalog and scratch; a crashed busy worker resumes", async (t) => {
  // The crash reports its exit: collected, not printed.
  const f = await workerFixture({ gated: true, failures: true });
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
      const held = await c.get(Conversations, {});
      // Admission, not the types, keeps owner methods from an agent's worker (and worker reports from owners).
      assert.ok(held.granted.has("worker") && !held.granted.has("owner"));
      assert.equal(held.create, undefined);
      assert.ok(f.list.granted.has("owner") && !f.list.granted.has("worker"));
      assert.equal(f.list.report, undefined);
      const reports = expectGranted(held, "report");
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
  const status = expectGranted(
    await f.client.get(ConversationStatus, {}, ctx),
    ...STATUS_OWNER,
  );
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
