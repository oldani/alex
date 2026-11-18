import assert from "node:assert/strict";
import test from "node:test";
import { readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { workerFixture } from "#support/workers.ts";
import { ctx } from "#support/chord.ts";
import { until } from "@alex/app/v1";
import type { EntryRecord } from "@earendil-works/pi-durable";
import { ConversationArtifacts } from "#plugins/artifacts/contract.ts";

/** A faux answer calling `name` with `args`, as the fixture's `responses` source. */
const call = (name: string, args: object) =>
  `fauxAssistantMessage(fauxToolCall(${JSON.stringify(name)},${JSON.stringify(args)}),{stopReason:"toolUse"})`;
/** A faux answer running `code` in code mode. */
const script = (code: string) => call("codemode", { code });
const answer = (text: string) =>
  `fauxAssistantMessage(${JSON.stringify(text)})`;
const responses = (...messages: string[]) => `[${messages.join(",")}]`;

/** Every tool result of the original branch once the run answered `done`. */
type Fixture = Awaited<ReturnType<typeof workerFixture>>;
async function results(
  transcript: Awaited<ReturnType<Fixture["transcript"]>>,
  done: string,
) {
  await until(
    transcript.view,
    (v) =>
      v.entries.some((e) =>
        e.model?.some(
          (m) =>
            m.role === "assistant" &&
            m.content.some((p) => p.type === "text" && p.text === done),
        ),
      ),
    ctx,
  );
  const page = await transcript.entries(
    { order: "ascending", limit: 200 },
    ctx,
  );
  return page.items.flatMap((e: EntryRecord) =>
    (e.model ?? []).flatMap((m) => (m.role === "toolResult" ? [m] : [])),
  );
}
const text = (result: { content: readonly { type: string }[] } | undefined) =>
  (result?.content ?? [])
    .map((part) => ("text" in part ? String(part.text) : ""))
    .join("");
/** The details each nested call of a codemode result carries, in call order. */
const nestedDetails = (result: { details?: unknown } | undefined) =>
  (
    (result?.details ?? { calls: [] }) as { calls: { details?: unknown }[] }
  ).calls.map((call) => call.details);

test("the model can write, edit, read, list, and delete artifacts directly", {
  timeout: 30000,
}, async (t) => {
  const id = "chart";
  const f = await workerFixture({
    tokensPerSecond: 100000,
    responses: responses(
      call("artifact_write", { title: "Chart", content: "<p>one</p>" }),
      call("artifact_edit", { id, edits: [{ old: "one", new: "two" }] }),
      call("artifact_read", { id, version: 1 }),
      call("artifact_list", {}),
      call("artifact_delete", { id }),
      answer("Done"),
      answer("Title"),
    ),
  });
  t.after(() => f.close());
  const { conversationId, transcript } = await f.create("Make a chart");
  const tools = await results(transcript, "Done");
  assert.deepEqual(
    tools.map((tool) => [tool.toolName, tool.isError]),
    [
      ["artifact_write", false],
      ["artifact_edit", false],
      ["artifact_read", false],
      ["artifact_list", false],
      ["artifact_delete", false],
    ],
  );
  const ref = { id, kind: "html", title: "Chart" };
  assert.deepEqual(tools[0]?.details, { artifact: { ...ref, version: 1 } });
  assert.deepEqual(tools[1]?.details, { artifact: { ...ref, version: 2 } });
  assert.match(text(tools[2]), /<p>one<\/p>/);
  assert.match(text(tools[3]), /chart \(html, v2\): Chart/);
  const artifacts = await f.client.get(
    ConversationArtifacts,
    { conversation: conversationId },
    ctx,
  );
  assert.equal(artifacts.artifacts.value[0]?.deleted, true);
});

test("scripts write and edit versions; a failed edit writes none", {
  timeout: 30000,
}, async (t) => {
  const code = `const a = await tools.artifact_write({ title: "Sales chart", content: "<p>one</p>" });
await tools.artifact_write({ id: a.id, content: "<p>two</p>" });
const e = await tools.artifact_edit({ id: a.id, edits: [{ old: "two", new: "three" }] });
let failed = "";
try { await tools.artifact_edit({ id: a.id, edits: [{ old: "p", new: "div" }, { old: "missing", new: "x" }] }); } catch (error) { failed = String(error.message ?? error); }
return "edited v" + e.version + " " + failed;`;
  const f = await workerFixture({
    tokensPerSecond: 100000,
    responses: responses(script(code), answer("Done"), answer("Title")),
  });
  t.after(() => f.close());
  const { conversationId: id, transcript } = await f.create("Make a chart");
  const [result] = await results(transcript, "Done");
  assert.equal(result?.isError, false);
  assert.match(text(result), /edited v3 .*edits\[0\].*more than once/s);
  assert.match(text(result), /edits\[1\].*not found/);
  // Each write's card shows the version it wrote; the failed edit has none.
  const ref = (version: number) => ({
    artifact: {
      id: "sales-chart",
      kind: "html",
      title: "Sales chart",
      version,
    },
  });
  assert.deepEqual(nestedDetails(result), [ref(1), ref(2), ref(3), undefined]);
  const artifacts = await f.client.get(
    ConversationArtifacts,
    { conversation: id },
    ctx,
  );
  assert.equal(artifacts.artifacts.value[0]?.version, 3);
  assert.deepEqual(await artifacts.read({ id: "sales-chart" }, ctx), {
    id: "sales-chart",
    kind: "html",
    title: "Sales chart",
    version: 3,
    content: "<p>three</p>",
  });
  assert.equal(
    (await artifacts.read({ id: "sales-chart", version: 1 }, ctx)).content,
    "<p>one</p>",
  );
  await assert.rejects(
    artifacts.read({ id: "sales-chart", version: 4 }, ctx),
    /no version 4/,
  );
  // The artifacts live in the worker's folder: deleting the conversation deletes them.
  await artifacts.release();
  await f.list.settle({ id, settled: true }, ctx);
  assert.deepEqual(await f.list.deleteSettled({}, ctx), { deleted: 1 });
  assert.equal(
    await stat(join(f.home, "workers/conversation", id)).catch(() => null),
    null,
  );
});

test("a path is copied once; Markdown paths and oversized pages are refused", {
  timeout: 30000,
}, async (t) => {
  const code = `const notes = await tools.artifact_write({ path: "notes.html" });
const refused = [];
for (const args of [{ path: "notes.md" }, { id: notes.id, content: "x".repeat(2 * 1024 * 1024 + 1) }]) {
  try { await tools.artifact_write(args); } catch (error) { refused.push(String(error.message ?? error)); }
}
return notes.id + " v" + notes.version + "\\n" + refused.join("\\n");`;
  const f = await workerFixture({
    tokensPerSecond: 100000,
    responses: responses(
      call("bash", {
        command:
          "printf '<p>Notes</p>' > notes.html; printf '# Notes' > notes.md",
      }),
      script(code),
      answer("Done"),
      answer("Title"),
    ),
  });
  t.after(() => f.close());
  const { conversationId: id, chat, transcript } = await f.create("Notes");
  const [, result] = await results(transcript, "Done");
  assert.equal(result?.isError, false);
  assert.match(text(result), /notes v1\n.*\.html file\n.*2 MiB/);
  const notes = join(chat.meta.value.cwd, "notes.html");
  assert.equal(await readFile(notes, "utf8"), "<p>Notes</p>");
  await writeFile(notes, "<p>Changed</p>");
  const artifacts = await f.client.get(
    ConversationArtifacts,
    { conversation: id },
    ctx,
  );
  assert.deepEqual(await artifacts.read({ id: "notes" }, ctx), {
    id: "notes",
    kind: "html",
    title: "notes",
    version: 1,
    content: "<p>Notes</p>",
  });
});
