import assert from "node:assert/strict";
import test from "node:test";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { workerFixture } from "../../src/testing/workers.ts";
import { ctx } from "../../src/testing/chord.ts";
import { until } from "@alex/app/v1";
test("Chat over a relayed memory link: send, configure, paging, late join, delete", {
  timeout: 30000,
}, async (t) => {
  const f = await workerFixture();
  t.after(() => f.close());
  const { conversationId: id, chat } = await f.create();
  assert.equal(chat.variant, "owner");
  assert.ok(f.list.list.value.some((r) => r.id === id));
  await until(
    chat.view,
    (v) => v.entries.some((e) => e.model?.some((m) => m.role === "assistant")),
    ctx,
  );
  await chat.configure({ title: "Renamed" }, ctx);
  assert.equal(chat.meta.value.title, "Renamed");
  assert.equal(f.list.list.value.find((r) => r.id === id)?.title, "Renamed");
  const page = await chat.entries({ order: "ascending", limit: 1 }, ctx);
  assert.equal(page.items.length, 1);
  const { clientOf } = await import("../../src/testing/chord.ts");
  const second = await clientOf(f.server.host);
  t.after(() => second.client.close(ctx));
  const { Chat } = await import("./contract.ts");
  const late = await second.client.get(Chat, { conversation: id }, ctx);
  assert.equal(late.meta.value.title, "Renamed");
  await chat.stop({}, ctx);
  await chat.configure({ settled: true }, ctx);
  assert.equal(f.list.list.value.find((r) => r.id === id)?.settled, true);
  await f.list.delete({ id }, ctx);
  assert.ok(!f.list.list.value.some((r) => r.id === id));
  assert.equal(
    await stat(join(f.home, "workers/conversation", id)).catch(() => null),
    null,
  );
  assert.equal(await stat(join(f.home, "scratch", id)).catch(() => null), null);
});
test("the draft persists across a worker restart and sending clears it", {
  timeout: 30000,
}, async (t) => {
  const f = await workerFixture();
  t.after(() => f.close());
  const { conversationId: id, chat } = await f.create();
  await chat.saveDraft({ text: "Half a thought" }, ctx);
  assert.equal(chat.draft.value.text, "Half a thought");
  const states = f.server.workers.workers.state,
    key = `conversation|${id}`;
  const old = states.value[key];
  assert.ok(old && old.status === "running");
  process.kill(old.pid, "SIGKILL");
  await until(
    states,
    (s) => s[key]?.status === "running" && s[key].pid !== old.pid,
    ctx,
  );
  await until(chat.state, (s) => s.kind === "live", ctx);
  const { clientOf } = await import("../../src/testing/chord.ts");
  const other = await clientOf(f.server.host);
  t.after(() => other.client.close(ctx));
  const { Chat } = await import("./contract.ts");
  const phone = await other.client.get(Chat, { conversation: id }, ctx);
  assert.equal(phone.draft.value.text, "Half a thought");
  await chat.send(
    {
      content: "Half a thought",
      requestId: "draft-send",
      whenBusy: "followUp",
    },
    ctx,
  );
  assert.equal(chat.draft.value.text, "");
  // A retry of an accepted send (its answer was lost) never clears a newer draft.
  await chat.saveDraft({ text: "Newer thought" }, ctx);
  await chat.send(
    {
      content: "Half a thought",
      requestId: "draft-send",
      whenBusy: "followUp",
    },
    ctx,
  );
  assert.equal(chat.draft.value.text, "Newer thought");
  // A new send of other text keeps an edited draft too.
  await chat.send(
    { content: "Something else", requestId: "other", whenBusy: "followUp" },
    ctx,
  );
  assert.equal(chat.draft.value.text, "Newer thought");
  await chat.stop({}, ctx);
});
