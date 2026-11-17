import assert from "node:assert/strict";
import test from "node:test";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { workerFixture } from "#support/workers.ts";
import { ctx } from "#support/chord.ts";
import { until } from "#src/app/v1/index.ts";
test("explicit titles rollout keeps the worker and running stream, next title uses new code", {
  timeout: 20000,
}, async (t) => {
  const f = await workerFixture();
  t.after(() => f.close());
  const { conversationId: id, chat, transcript } = await f.create("Title this");
  const path = join(f.root, "titles/titles.ts");
  const code = await readFile(path, "utf8");
  await writeFile(
    path,
    code.replace("doc.title = title;", 'doc.title = "Reloaded title";'),
  );
  const built = await f.server.plugins.build(["@alex/titles"], ctx);
  const result = await f.server.plugins.rollout(
    [
      f.server.plugins.step("server", f.server.host),
      f.server.workers.workers.step("workers"),
    ],
    built,
    ctx,
  );
  assert.ok(result);
  await until(chat.meta, (v) => v.title === "Reloaded title", ctx);
  assert.equal(f.server.workers.generation(id), 1);
  await until(
    transcript.view,
    (v) => v.entries.some((e) => e.model?.some((m) => m.role === "assistant")),
    ctx,
  );
});
