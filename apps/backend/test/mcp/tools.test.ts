import assert from "node:assert/strict";
import test from "node:test";
import { until } from "@alex/app/v1";
import { ctx } from "#support/chord.ts";
import { fixtureEntry, mcpFixture } from "#support/mcp.ts";

test("code mode scripts call a conversation's MCP tools", async (t) => {
  const code =
    'const found=await searchTools("echo",{namespace:"mcp__fixture"});const r=await tools.mcp__fixture__echo({text:"hi"});return found.map(t=>t.name).join()+" "+r.content[0].text;';
  const f = await mcpFixture({
    responses: `[fauxAssistantMessage(fauxToolCall("codemode",{code:${JSON.stringify(code)}}),{stopReason:"toolUse"}),fauxAssistantMessage("Done"),fauxAssistantMessage("Script title")]`,
  });
  t.after(() => f.close());
  await f.owner.importJson(
    { text: JSON.stringify({ mcpServers: { fixture: fixtureEntry() } }) },
    ctx,
  );
  // The first message waits for the conversation's server to list its tools.
  const { transcript } = await f.create("Echo through MCP");
  await until(
    transcript.view,
    (v) => v.entries.some((e) => e.model?.some((m) => m.role === "toolResult")),
    ctx,
  );
  const page = await transcript.entries(
    { order: "ascending", limit: 100 },
    ctx,
  );
  const result = page.items
    .flatMap((e) => e.model ?? [])
    .find((m) => m.role === "toolResult");
  assert.ok(result && result.role === "toolResult");
  assert.equal(result.isError, false);
  assert.match(JSON.stringify(result.content), /mcp__fixture__echo echo: hi/);
});
