import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import { workerFixture } from "../support/workers.ts";
import { gitRepo, directoryHash } from "../support/git.ts";
import { ctx } from "../support/chord.ts";
import { until } from "@alex/app/v1";
import { Projects } from "../../plugins/projects/contract.ts";
import { ConversationFiles } from "../../plugins/files/contract.ts";

test("snapshots count bash and nested codemode writes, without touching the project git directory", {
  timeout: 30000,
}, async (t) => {
  const repo = await gitRepo();
  t.after(() => repo.close());
  await writeFile(join(repo.path, "large.bin"), Buffer.alloc(3 * 1024 * 1024));
  const code = 'await tools.write({path:"b.txt",content:"b\\nnew\\n"});';
  const f = await workerFixture({
    tokensPerSecond: 1000,
    responses: `[
    fauxAssistantMessage(fauxToolCall("bash",{command:"sleep 0.2; printf 'x\\n' >> a.txt"}),{stopReason:"toolUse"}),
    fauxAssistantMessage(fauxToolCall("codemode",{code:${JSON.stringify(code)}}),{stopReason:"toolUse"}),
    fauxAssistantMessage("Done"),fauxAssistantMessage("Files title")
  ]`,
  });
  t.after(() => f.close());
  const projects = await f.client.get(Projects, {}, ctx);
  assert.equal(projects.variant, "owner");
  if (projects.variant !== "owner") return;
  const project = await projects.add({ path: repo.path }, ctx);
  const before = await directoryHash(join(repo.path, ".git"));
  const { chat, conversationId } = await f.create("Edit files", {
    projectId: project.id,
  });
  await until(
    chat.view,
    (v) =>
      v.entries.some((e) =>
        e.model?.some(
          (m) =>
            m.role === "assistant" &&
            m.content.some((p) => p.type === "toolCall" && p.name === "bash"),
        ),
      ),
    ctx,
  );
  await chat.send(
    {
      content: "Keep both edits in this run",
      requestId: "steer-files",
      whenBusy: "steer",
    },
    ctx,
  );
  const files = await f.client.get(
    ConversationFiles,
    { conversation: conversationId },
    ctx,
  );
  assert.equal(files.variant, "owner");
  if (files.variant !== "owner") return;
  const steps = await until(files.steps, (s) => s.length === 2, ctx);
  assert.equal(new Set(steps.map((s) => s.turn)).size, 1);
  assert.deepEqual(
    steps.map((s) => s.files[0]?.path),
    ["a.txt", "b.txt"],
  );
  assert.equal(steps[0]?.files[0]?.additions, 1);
  assert.deepEqual(files.changes.value.map((c) => c.path).sort(), [
    "a.txt",
    "b.txt",
  ]);
  assert.equal(await directoryHash(join(repo.path, ".git")), before);
  assert.ok(chat);
});
