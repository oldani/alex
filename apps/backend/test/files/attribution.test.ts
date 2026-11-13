import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import { gitRepo } from "../support/git.ts";
import { workerFixture } from "../support/workers.ts";
import { ctx } from "../support/chord.ts";
import { until } from "@alex/app/v1";
import { runGit } from "../../src/app/v1/node/git-process.ts";
import { Projects } from "../../plugins/projects/contract.ts";
import { ConversationFiles } from "../../plugins/files/contract.ts";

test("moving HEAD does not count, but a commit authored during a step does", {
  timeout: 20000,
}, async (t) => {
  const repo = await gitRepo();
  t.after(() => repo.close());
  await repo.git("checkout", "-qb", "other");
  await writeFile(join(repo.path, "c.txt"), "other branch\n");
  await repo.git("add", ".");
  const commit = await runGit(["commit", "-qm", "old branch"], {
    cwd: repo.path,
    env: {
      GIT_AUTHOR_DATE: "2000-01-01T00:00:00Z",
      GIT_COMMITTER_DATE: "2000-01-01T00:00:00Z",
    },
  });
  assert.equal(commit.code, 0);
  await repo.git("checkout", "-q", "main");
  const f = await workerFixture({
    tokensPerSecond: 1000,
    responses: `[
    fauxAssistantMessage(fauxToolCall("bash",{command:"git checkout -q other"}),{stopReason:"toolUse"}),
    fauxAssistantMessage(fauxToolCall("bash",{command:"printf 'committed\\n' >> a.txt && git commit -qam changed"}),{stopReason:"toolUse"}),
    fauxAssistantMessage("Done"),fauxAssistantMessage("Title")
  ]`,
  });
  t.after(() => f.close());
  const projects = await f.client.get(Projects, {}, ctx);
  if (projects.variant !== "owner") throw new Error("Owner required");
  const project = await projects.add({ path: repo.path }, ctx);
  const { conversationId } = await f.create("Switch and commit", {
    projectId: project.id,
  });
  const files = await f.client.get(
    ConversationFiles,
    { conversation: conversationId },
    ctx,
  );
  if (files.variant !== "owner") throw new Error("Owner required");
  const changes = await until(files.changes, (c) => c.length > 0, ctx);
  assert.deepEqual(
    changes.map((c) => c.path),
    ["a.txt"],
  );
  assert.equal(files.steps.value.length, 1);
  assert.equal(files.repo.value?.branch, "other");
});
