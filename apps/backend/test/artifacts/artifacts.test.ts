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
const call = (name: string, args: object, id?: string) =>
  `fauxAssistantMessage(fauxToolCall(${JSON.stringify(name)},${JSON.stringify(args)}${id ? `,{id:${JSON.stringify(id)}}` : ""}),{stopReason:"toolUse"})`;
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
const text = (result: { content: readonly { type: string }[] }) =>
  result.content
    .map((part) => ("text" in part ? String(part.text) : ""))
    .join("");

test("writes and edits add versions; failed edits write none", {
  timeout: 30000,
}, async (t) => {
  const f = await workerFixture({
    tokensPerSecond: 100000,
    responses: responses(
      call(
        "artifact",
        {
          action: "write",
          title: "Sales chart",
          content: "<p>one</p>",
        },
        "w1",
      ),
      call(
        "artifact",
        { action: "write", id: "sales-chart", content: "<p>two</p>" },
        "w2",
      ),
      call(
        "artifact",
        {
          action: "edit",
          id: "sales-chart",
          edits: [{ old: "two", new: "three" }],
        },
        "e1",
      ),
      // The same model call ID in another task: a separate call, which writes its own version.
      call(
        "artifact",
        {
          action: "edit",
          id: "sales-chart",
          edits: [{ old: "three", new: "four" }],
        },
        "e1",
      ),
      call(
        "artifact",
        {
          action: "edit",
          id: "sales-chart",
          edits: [
            { old: "p", new: "div" },
            { old: "missing", new: "x" },
          ],
        },
        "e2",
      ),
      answer("Done"),
      answer("Title"),
    ),
  });
  t.after(() => f.close());
  const { conversationId: id, transcript } = await f.create("Make a chart");
  const tools = await results(transcript, "Done");
  assert.deepEqual(
    tools.map((r) => r.isError),
    [false, false, false, false, true],
  );
  assert.match(text(tools[4] ?? { content: [] }), /edits\[0\].*more than once/);
  assert.match(text(tools[4] ?? { content: [] }), /edits\[1\].*not found/);
  assert.deepEqual(tools[2]?.details, {
    artifact: {
      id: "sales-chart",
      kind: "html",
      title: "Sales chart",
      version: 3,
    },
  });
  assert.deepEqual(tools[3]?.details, {
    artifact: {
      id: "sales-chart",
      kind: "html",
      title: "Sales chart",
      version: 4,
    },
  });
  const artifacts = await f.client.get(
    ConversationArtifacts,
    { conversation: id },
    ctx,
  );
  const [summary] = artifacts.artifacts.value;
  assert.equal(summary?.version, 4);
  assert.deepEqual(await artifacts.read({ id: "sales-chart" }, ctx), {
    id: "sales-chart",
    kind: "html",
    title: "Sales chart",
    version: 4,
    content: "<p>four</p>",
  });
  assert.equal(
    (await artifacts.read({ id: "sales-chart", version: 1 }, ctx)).content,
    "<p>one</p>",
  );
  await assert.rejects(
    artifacts.read({ id: "sales-chart", version: 5 }, ctx),
    /no version 5/,
  );
  // The artifacts live in the worker's folder: deleting the conversation deletes them.
  await artifacts.release();
  await f.list.delete({ id }, ctx);
  assert.equal(
    await stat(join(f.home, "workers/conversation", id)).catch(() => null),
    null,
  );
});

test("a path is copied once, and codemode scripts write through tools.artifact", {
  timeout: 30000,
}, async (t) => {
  const script = `const a = await tools.artifact({ action: "write", title: "Chart", content: "<b>hi</b>" });
let error = "";
try { await tools.artifact({ action: "write", id: a.id, content: "x".repeat(2 * 1024 * 1024 + 1) }); } catch (e) { error = String(e.message ?? e); }
return a.id + " v" + a.version + " " + error;`;
  const f = await workerFixture({
    tokensPerSecond: 100000,
    responses: responses(
      call("bash", {
        command:
          "printf '<p>Notes</p>' > notes.html; printf '# Notes' > notes.md",
      }),
      call("artifact", { action: "write", path: "notes.html" }),
      // New artifacts are HTML only.
      call("artifact", { action: "write", path: "notes.md" }),
      call("codemode", { code: script }),
      answer("Done"),
      answer("Title"),
    ),
  });
  t.after(() => f.close());
  const { conversationId: id, chat, transcript } = await f.create("Notes");
  const tools = await results(transcript, "Done");
  assert.deepEqual(
    tools.map((r) => r.isError),
    [false, false, true, false],
  );
  assert.match(text(tools[2] ?? { content: [] }), /\.html file/);
  // Too large: the script sees the error; no version is written.
  assert.match(text(tools[3] ?? { content: [] }), /chart v1 .*2 MiB/);
  const details = tools[3]?.details as { calls: { details?: unknown }[] };
  assert.deepEqual(details.calls[0]?.details, {
    artifact: { id: "chart", kind: "html", title: "Chart", version: 1 },
  });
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
  assert.equal(
    (await artifacts.read({ id: "chart" }, ctx)).version,
    1,
    "the oversized write added no version",
  );
});
