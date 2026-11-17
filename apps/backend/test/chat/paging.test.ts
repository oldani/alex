import assert from "node:assert/strict";
import test from "node:test";
import type { LiveState } from "@earendil-works/pi-durable";
import { workerFixture } from "#support/workers.ts";
import { ctx } from "#support/chord.ts";
import { until } from "@alex/app/v1";
test("the live window trims while entries pages retain the entire worker history", {
  timeout: 30000,
}, async (t) => {
  const f = await workerFixture({
    tokensPerSecond: 5000,
    responses: 'Array.from({length:120},()=>fauxAssistantMessage("OK"))',
  });
  t.after(() => f.close());
  const { chat, transcript } = await f.create("Page 0");
  for (let index = 0; index < 56; index++) {
    const text = `Page ${index}`;
    if (index)
      await chat.send({ content: text, requestId: `page-${index}` }, ctx);
    await until(
      transcript.view,
      (view) => {
        const at = view.entries.findIndex((e) =>
          e.model?.some((m) => m.role === "user" && m.content === text),
        );
        return (
          at >= 0 &&
          view.entries
            .slice(at + 1)
            .some((e) => e.model?.some((m) => m.role === "assistant")) &&
          !(view.docs["pi.live"] as LiveState | undefined)?.run
        );
      },
      ctx,
    );
  }
  assert.ok(transcript.view.value.before);
  assert.ok(transcript.view.value.entries.length <= 100);
  const users: string[] = [];
  let max: string | undefined;
  do {
    const page = await transcript.entries(
      { order: "descending", limit: 17, ...(max ? { max } : {}) },
      ctx,
    );
    for (const entry of page.items)
      for (const message of entry.model ?? [])
        if (message.role === "user" && typeof message.content === "string")
          users.push(message.content);
    max = page.next;
  } while (max);
  assert.equal(users.length, 56);
  assert.equal(new Set(users).size, 56);
  assert.equal(users.at(-1), "Page 0");
});
