import { uuidv7 } from "@earendil-works/pi-ai";
import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { InboxState, LiveState } from "@earendil-works/pi-durable";
import { workerFixture } from "../../src/testing/workers.ts";
import { ctx } from "../../src/testing/chord.ts";
import { until } from "@alex/app/v1";
import { Projects } from "../projects/contract.ts";
import { Chat } from "./contract.ts";
test("send, follow-up, withdraw, steer, abort and continue use Durable admissions", {
  timeout: 20000,
}, async (t) => {
  const f = await workerFixture();
  t.after(() => f.close());
  const { chat } = await f.create();
  await until(
    chat.view,
    (v) => !!(v.docs["pi.live"] as LiveState | undefined)?.run,
    ctx,
  );
  const queued = await chat.send(
    { content: "Queued follow-up", requestId: "follow", whenBusy: "followUp" },
    ctx,
  );
  await until(
    chat.view,
    (v) =>
      (v.docs["pi.inbox"] as InboxState | undefined)?.items.some(
        (i) => String(i.id) === queued.submissionId,
      ) ?? false,
    ctx,
  );
  await chat.withdraw({ submissionId: queued.submissionId }, ctx);
  await until(
    chat.view,
    (v) =>
      !(v.docs["pi.inbox"] as InboxState | undefined)?.items.some(
        (i) => String(i.id) === queued.submissionId,
      ),
    ctx,
  );
  const first = await chat.send(
    { content: "Steer this run", requestId: "steer", whenBusy: "steer" },
    ctx,
  );
  const duplicate = await chat.send(
    { content: "Steer this run", requestId: "steer", whenBusy: "steer" },
    ctx,
  );
  assert.equal(first.submissionId, duplicate.submissionId);
  // Placed messages carry their request ID, so the page reconciles its outbox by identity.
  await until(
    chat.view,
    (v) =>
      v.entries.some(
        (e) =>
          e.kind === "alex.user" &&
          (e.data as { requestId?: string } | undefined)?.requestId === "steer",
      ),
    ctx,
  );
  await chat.send(
    { content: "Back to me", requestId: "back", whenBusy: "followUp" },
    ctx,
  );
  const { restored } = await chat.stop({}, ctx);
  assert.ok(restored.includes("Back to me"), String(restored));
  await until(
    chat.view,
    (v) => !(v.docs["pi.live"] as LiveState | undefined)?.run,
    ctx,
  );
  const continued = await chat.continue({ requestId: "continue" }, ctx);
  assert.match(continued.submissionId, /^[1-9][0-9]*$/);
  await until(
    chat.view,
    (v) => v.entries.some((e) => e.model?.some((m) => m.role === "assistant")),
    ctx,
  );
  await chat.stop({}, ctx);
});
test("project tools use the real cwd; deleting a conversation never removes the project", {
  timeout: 20000,
}, async (t) => {
  const f = await workerFixture({
    responses:
      '[fauxAssistantMessage(fauxToolCall("bash",{command:"pwd > tool-cwd.txt"}),{stopReason:"toolUse"}),fauxAssistantMessage("Done"),fauxAssistantMessage("Cwd title")]',
  });
  t.after(() => f.close());
  const cwd = join(f.home, "project");
  await mkdir(cwd);
  const projects = await f.client.get(Projects, {}, ctx);
  const project = await projects.add({ path: cwd }, ctx);
  const { conversationId: id } = await f.list.create(
    {
      id: uuidv7(),
      projectId: project.id,
      model: { provider: "faux", modelId: "faux-1" },
      thinking: "off",
      content: "Print cwd",
      requestId: "cwd",
    },
    ctx,
  );
  const chat = await f.client.get(Chat, { conversation: id }, ctx);
  await until(
    chat.view,
    (v) => v.entries.some((e) => e.model?.some((m) => m.role === "toolResult")),
    ctx,
  );
  assert.equal((await readFile(join(cwd, "tool-cwd.txt"), "utf8")).trim(), cwd);
  await chat.stop({}, ctx);
  await f.list.delete({ id }, ctx);
  assert.ok((await stat(cwd)).isDirectory());
});
test("scratch prompt templates expand at admission; slash text is otherwise sent as typed", {
  timeout: 20000,
}, async (t) => {
  const f = await workerFixture();
  t.after(() => f.close());
  await mkdir(join(f.home, "prompts"));
  await writeFile(join(f.home, "prompts/hello.md"), "Expanded $1");
  const { chat, conversationId: id } = await f.create("/hello world");
  const marker = join(f.home, "scratch", id, "keep.txt");
  await writeFile(marker, "Keep this folder");
  await assert.rejects(
    f.list.create(
      {
        id,
        projectId: null,
        model: { provider: "faux", modelId: "faux-1" },
        thinking: "off",
        content: "duplicate",
        requestId: "duplicate",
      },
      ctx,
    ),
    /already in use/,
  );
  assert.equal(await readFile(marker, "utf8"), "Keep this folder");
  await until(
    chat.view,
    (v) =>
      v.entries.some((e) =>
        e.model?.some(
          (m) => m.role === "user" && m.content === "Expanded world",
        ),
      ),
    ctx,
  );
  await chat.send(
    { content: "/rename Not a command", requestId: "rename" },
    ctx,
  );
  await until(
    chat.view,
    (v) =>
      v.entries.some((e) =>
        e.model?.some(
          (m) => m.role === "user" && m.content === "/rename Not a command",
        ),
      ),
    ctx,
  );
  assert.notEqual(chat.meta.value.title, "Not a command");
  await assert.rejects(
    chat.withdraw({ submissionId: "999999" }, ctx),
    /Queued message not found/,
  );
  await assert.rejects(chat.entries({ min: "0" }, ctx), /expected to match/);
  await chat.stop({}, ctx);
});
