import assert from "node:assert/strict";
import test from "node:test";
import { workerFixture } from "../../src/testing/workers.ts";
import { ctx } from "../../src/testing/chord.ts";
import { until } from "@alex/app/v1";
test("codemode executes nested coding tools through Chat", {
  timeout: 20000,
}, async (t) => {
  const code =
    'const a=await tools.bash({command:"echo one"});const b=await tools.bash({command:"echo two"});return a.output.trim()+b.output.trim();';
  const f = await workerFixture({
    responses: `[fauxAssistantMessage(fauxToolCall("codemode",{code:${JSON.stringify(code)}}),{stopReason:"toolUse"}),fauxAssistantMessage("Done"),fauxAssistantMessage("Script title")]`,
  });
  t.after(() => f.close());
  const { chat } = await f.create("Run a script");
  await until(
    chat.view,
    (v) => v.entries.some((e) => e.model?.some((m) => m.role === "toolResult")),
    ctx,
  );
  const page = await chat.entries({ order: "ascending", limit: 100 }, ctx);
  const result = page.items
    .flatMap((e) => e.model ?? [])
    .find((m) => m.role === "toolResult");
  assert.ok(result && result.role === "toolResult");
  assert.equal(result.isError, false);
  assert.match(JSON.stringify(result.content), /onetwo/);
  assert.match(JSON.stringify(result.details), /bash/);
});
