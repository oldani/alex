import assert from "node:assert/strict";
import test from "node:test";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { workerFixture } from "#support/workers.ts";
import { clientOf, ctx } from "#support/chord.ts";
import { until } from "@alex/app/v1";
import { Chat, type ReviewComment } from "#plugins/chat/contract.ts";
import { uuidv7 } from "@earendil-works/pi-ai";
test("Chat over a relayed memory link: send, configure, paging, late join, delete", async (t) => {
  const f = await workerFixture();
  t.after(() => f.close());
  const { conversationId: id, chat, transcript } = await f.create();
  assert.equal(chat.variant, "owner");
  assert.ok(f.sidebar.list.value.rows.some((r) => r.id === id));
  await until(
    transcript.view,
    (v) => v.entries.some((e) => e.model?.some((m) => m.role === "assistant")),
    ctx,
  );
  // Usage covers the conversation: it grows with the answer.
  await until(chat.stats, (stats) => stats.tokens > 0, ctx);
  await chat.configure({ title: "Renamed" }, ctx);
  assert.equal(chat.meta.value.title, "Renamed");
  assert.equal(
    f.sidebar.list.value.rows.find((r) => r.id === id)?.title,
    "Renamed",
  );
  const page = await transcript.entries({ order: "ascending", limit: 1 }, ctx);
  assert.equal(page.items.length, 1);
  const second = await clientOf(f.server.host);
  t.after(() => second.client.close(ctx));
  const late = await second.client.get(Chat, { conversation: id }, ctx);
  assert.equal(late.meta.value.title, "Renamed");
  await chat.stop({}, ctx);
  await chat.configure({ settled: true }, ctx);
  assert.equal(
    f.sidebar.list.value.rows.find((r) => r.id === id)?.settled,
    true,
  );
  assert.deepEqual(await f.list.deleteSettled({}, ctx), { deleted: 1 });
  assert.ok(!f.sidebar.list.value.rows.some((r) => r.id === id));
  assert.equal(
    await stat(join(f.home, "workers/conversation", id)).catch(() => null),
    null,
  );
  assert.equal(await stat(join(f.home, "scratch", id)).catch(() => null), null);
});
test("the draft is shared between devices and sending clears it", async (t) => {
  const f = await workerFixture();
  t.after(() => f.close());
  const { conversationId: id, chat: first } = await f.create();
  // Comments are stored in the worker and survive a restart.
  const comment = (text: string): ReviewComment => ({
    id: uuidv7(),
    path: "a.ts",
    view: "diff",
    stage: null,
    commit: null,
    side: "additions",
    start: 1,
    end: 2,
    quote: "a\nb",
    text,
    createdAt: Date.now(),
  });
  const [kept, sent] = [comment("Keep"), comment("Send")];
  await first.addComment(sent, ctx);
  await first.addComment(kept, ctx);
  await f.restart([]);
  const chat = await f.client.get(Chat, { conversation: id }, ctx);
  assert.deepEqual(
    chat.comments.value.comments.map((c) => c.text),
    ["Send", "Keep"],
  );
  await chat.saveDraft({ text: "Half a thought" }, ctx);
  assert.equal(chat.draft.value.text, "Half a thought");
  const other = await clientOf(f.server.host);
  t.after(() => other.client.close(ctx));
  const phone = await other.client.get(Chat, { conversation: id }, ctx);
  assert.equal(phone.draft.value.text, "Half a thought");
  await chat.send(
    {
      content: "Half a thought",
      requestId: "draft-send",
      whenBusy: "followUp",
      comments: [sent.id],
    },
    ctx,
  );
  assert.equal(chat.draft.value.text, "");
  assert.deepEqual(
    chat.comments.value.comments.map((c) => c.id),
    [kept.id],
  );
  // A retry of an accepted send (its answer was lost) never clears a newer draft.
  await chat.saveDraft({ text: "Newer thought" }, ctx);
  await chat.send(
    {
      content: "Half a thought",
      requestId: "draft-send",
      whenBusy: "followUp",
      comments: [sent.id, kept.id],
    },
    ctx,
  );
  assert.equal(chat.draft.value.text, "Newer thought");
  assert.deepEqual(
    chat.comments.value.comments.map((c) => c.id),
    [kept.id],
  );
  // A new send of other text keeps an edited draft too.
  await chat.send(
    { content: "Something else", requestId: "other", whenBusy: "followUp" },
    ctx,
  );
  assert.equal(chat.draft.value.text, "Newer thought");
  await chat.stop({}, ctx);
});
test("a new conversation has one branch; another branch can't be held", async (t) => {
  const f = await workerFixture();
  t.after(() => f.close());
  const { conversationId: id, chat } = await f.create();
  assert.deepEqual(chat.branches.value, {
    current: "1",
    branches: [{ id: "1", label: null }],
  });
  // The hold waits on the refused branch, failed with its cause, until it gives up.
  await assert.rejects(f.transcript(id, "2", 2000), /Branch not found/);
  await chat.stop({}, ctx);
});
