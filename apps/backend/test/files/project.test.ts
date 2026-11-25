import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import { until } from "@alex/app/v1";
import { ProjectFiles } from "#plugins/files/contract.ts";
import { Projects } from "#plugins/projects/contract.ts";
import { ctx } from "#support/chord.ts";
import { directoryHash, gitRepo } from "#support/git.ts";
import { workerFixture } from "#support/workers.ts";

test("a draft can browse its project's files, changes, and commits before creating a conversation", async (t) => {
  const repo = await gitRepo();
  t.after(() => repo.close());
  const f = await workerFixture();
  t.after(() => f.close());
  const projects = await f.client.get(Projects, {}, ctx);
  if (projects.variant !== "owner") throw new Error("Owner required");
  const project = await projects.add({ path: repo.path }, ctx);
  const before = await directoryHash(join(repo.path, ".git"));
  const files = await f.client.get(
    ProjectFiles,
    { project: project.id, watch: false },
    ctx,
  );
  if (files.variant !== "owner") throw new Error("Owner required");

  assert.equal(files.repo.value?.branch, "main");
  assert.ok((await files.files({}, ctx)).paths.includes("a.txt"));
  assert.deepEqual(await files.read({ path: "a.txt" }, ctx), {
    kind: "text",
    text: "a\n",
  });
  assert.equal(
    (await files.log({ skip: 0, limit: 10 }, ctx)).commits[0]?.subject,
    "initial",
  );

  // Opening a panel adds a watching hold; the preview already held sees the same folder's edits.
  await f.client.get(ProjectFiles, { project: project.id, watch: true }, ctx);
  await writeFile(join(repo.path, "a.txt"), "changed\n");
  assert.deepEqual(
    await until(files.changes, (changes) => changes.length > 0, ctx),
    [{ path: "a.txt", status: "modified", staged: null, unstaged: "modified" }],
  );
  assert.deepEqual((await files.diff({ path: "a.txt" }, ctx)).new, {
    kind: "text",
    text: "changed\n",
  });
  assert.equal(await directoryHash(join(repo.path, ".git")), before);

  // The owner acts on the checkout before the first message.
  await files.remove({ path: "b.txt" }, ctx);
  assert.equal(
    files.changes.value.find((c) => c.path === "b.txt")?.status,
    "deleted",
  );
  await files.createCommit({ message: "Remove b", all: true }, ctx);
  assert.equal(
    (await files.log({ skip: 0, limit: 1 }, ctx)).commits[0]?.subject,
    "Remove b",
  );
  assert.deepEqual(f.sidebar.list.value.rows, []);
});
