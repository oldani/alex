import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { workerFixture } from "../support/workers.ts";
import { gitRepo, directoryHash } from "../support/git.ts";
import { ctx } from "../support/chord.ts";
import { until } from "@alex/app/v1";
import { runGit } from "../../src/app/v1/node/git-process.ts";
import { Projects } from "../../plugins/projects/contract.ts";
import { ConversationFiles } from "../../plugins/files/contract.ts";

test("snapshots count bash and nested codemode writes, without touching the project git directory", {
  timeout: 30000,
}, async (t) => {
  const repo = await gitRepo();
  t.after(() => repo.close());
  await writeFile(join(repo.path, "large.bin"), Buffer.alloc(3 * 1024 * 1024));
  // Two nested repositories without a commit: git refuses each until it is left out.
  for (const nested of ["one", "two"]) {
    await mkdir(join(repo.path, nested));
    assert.equal(
      (await runGit(["init", "-q"], { cwd: join(repo.path, nested) })).code,
      0,
    );
    await writeFile(join(repo.path, nested, "x.txt"), "x\n");
  }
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
  if (projects.variant !== "owner") throw new Error("Owner required");
  const project = await projects.add({ path: repo.path }, ctx);
  const before = await directoryHash(join(repo.path, ".git"));
  const { conversationId } = await f.create("Edit files", {
    projectId: project.id,
  });
  const files = await f.client.get(
    ConversationFiles,
    { conversation: conversationId, watch: false },
    ctx,
  );
  if (files.variant !== "owner") throw new Error("Owner required");
  const changes = await until(files.changes, (c) => c.length === 2, ctx);
  assert.deepEqual(changes.map((c) => [c.path, c.additions]).sort(), [
    ["a.txt", 1],
    ["b.txt", 1],
  ]);
  assert.equal(await directoryHash(join(repo.path, ".git")), before);
});
