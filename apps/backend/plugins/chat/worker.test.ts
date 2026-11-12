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
  await chat.abort({}, ctx);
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
