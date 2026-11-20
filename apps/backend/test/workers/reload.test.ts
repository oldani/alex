import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { writeUntilMarked } from "#support/updates.ts";
import { join } from "node:path";
import { workerFixture } from "#support/workers.ts";
import { ctx } from "#support/chord.ts";
import { until } from "#src/app/v1/index.ts";
test("explicit titles rollout keeps the worker and active run, next title uses new code", {
  timeout: 20000,
}, async (t) => {
  const f = await workerFixture({ gated: [1] });
  t.after(() => f.close());
  const { conversationId: id, chat, transcript } = await f.create("Title this");
  await until(transcript.view, (view) => !!view.docs["pi.live"]?.run, ctx);
  await until(
    f.server.workers.workers.state,
    (state) => state[`conversation|${id}`]?.status === "running",
    ctx,
  );
  const path = join(f.root, "titles/titles.ts");
  const code = await readFile(path, "utf8");
  await writeUntilMarked(
    path,
    () => code.replace("doc.title = title;", 'doc.title = "Reloaded title";'),
    () => f.server.plugins.state.value.dirty.includes("@alex/titles"),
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
  assert.equal(result.stopped, undefined);
  const workers = result.steps.find((step) => step.name === "workers");
  assert.ok(
    workers?.hosts.some((host) => "report" in host),
    JSON.stringify(result),
  );
  await f.release();
  await until(chat.meta, (v) => v.title === "Reloaded title", ctx);
  assert.equal(f.server.workers.generation(id), 1);
  await until(
    transcript.view,
    (v) => v.entries.some((e) => e.model?.some((m) => m.role === "assistant")),
    ctx,
  );
});
