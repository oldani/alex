import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { rm } from "node:fs/promises";
import { workerFixture } from "../support/workers.ts";
import { gitRepo } from "../support/git.ts";
import { ctx } from "../support/chord.ts";
import { until } from "@alex/app/v1";
import { Projects } from "../../plugins/projects/contract.ts";
import { ConversationFiles } from "../../plugins/files/contract.ts";
test("a project-pruned blob is unavailable, not an error for the entire diff", {
  timeout: 20000,
}, async (t) => {
  const repo = await gitRepo();
  t.after(() => repo.close());
  const blob = await repo.git("rev-parse", "HEAD:a.txt");
  const f = await workerFixture({
    tokensPerSecond: 1000,
    responses:
      '[fauxAssistantMessage(fauxToolCall("bash",{command:"printf changed >> a.txt"}),{stopReason:"toolUse"}),fauxAssistantMessage("Done"),fauxAssistantMessage("Title")]',
  });
  t.after(() => f.close());
  const projects = await f.client.get(Projects, {}, ctx);
  if (projects.variant !== "owner") throw Error("Owner required");
  const p = await projects.add({ path: repo.path }, ctx);
  const { conversationId } = await f.create("Edit a", { projectId: p.id });
  const files = await f.client.get(
    ConversationFiles,
    { conversation: conversationId },
    ctx,
  );
  if (files.variant !== "owner") throw Error("Owner required");
  const [step] = await until(files.steps, (s) => s.length === 1, ctx);
  assert.ok(step);
  await rm(join(repo.path, ".git/objects", blob.slice(0, 2), blob.slice(2)));
  const diff = await files.diff(
    { path: "a.txt", view: { kind: "step", entry: step.entry } },
    ctx,
  );
  assert.equal(diff.old.kind, "unavailable");
  assert.deepEqual(diff.new, { kind: "text", text: "a\nchanged" });
});
