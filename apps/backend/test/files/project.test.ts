import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import { expectVariant, until } from "@alex/app/v1";
import { ProjectFiles } from "#plugins/files/contract.ts";
import { Projects } from "#plugins/projects/contract.ts";
import { ConversationStatus } from "#plugins/status/contract.ts";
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

test("the project checkout switches git branches, never while a conversation works in it", async (t) => {
  const repo = await gitRepo();
  t.after(() => repo.close());
  const f = await workerFixture({ gated: true });
  t.after(() => f.close());
  const projects = expectVariant(
    await f.client.get(Projects, {}, ctx),
    "owner",
  );
  // `feature` changes b.txt; `shared` only exists on the remote; `taken` is checked out in another worktree.
  await repo.git("switch", "-qc", "feature");
  await writeFile(join(repo.path, "b.txt"), "feature\n");
  await repo.git("commit", "-qam", "feature");
  await repo.git("switch", "-q", "main");
  await repo.git("branch", "shared");
  await repo.git("remote", "add", "origin", repo.path);
  await repo.git("fetch", "-q", "origin");
  await repo.git("branch", "-D", "shared");
  const elsewhere = join(f.home, "elsewhere");
  await repo.git("worktree", "add", "-qb", "taken", elsewhere);
  const project = await projects.add({ path: repo.path }, ctx);
  const branches = await projects.branches({ id: project.id }, ctx);
  assert.equal(branches.current, "main");
  assert.deepEqual(branches.elsewhere, ["taken"]);
  assert.ok(branches.remote.includes("origin/shared"));
  const files = expectVariant(
    await f.client.get(
      ProjectFiles,
      { project: project.id, watch: false },
      ctx,
    ),
    "owner",
  );
  const refused = (code: string) => (error: Error & { code?: string }) =>
    error.code === code;

  // A change that doesn't conflict comes along.
  await writeFile(join(repo.path, "a.txt"), "carried\n");
  await files.switchBranch({ name: "feature" }, ctx);
  assert.equal(files.repo.value?.branch, "feature");
  assert.deepEqual(
    files.changes.value.map((c) => c.path),
    ["a.txt"],
  );
  // One that conflicts is refused, and the checkout stays as it was.
  await writeFile(join(repo.path, "b.txt"), "mine\n");
  await assert.rejects(
    files.switchBranch({ name: "main" }, ctx),
    refused("checkout_failed"),
  );
  assert.equal(files.repo.value?.branch, "feature");
  await files.discard({ paths: ["a.txt", "b.txt"] }, ctx);
  await assert.rejects(
    files.switchBranch({ name: "taken" }, ctx),
    /another worktree/,
  );
  await assert.rejects(
    files.switchBranch({ name: "missing" }, ctx),
    refused("branch_not_found"),
  );
  // A remote git branch checks out as a local one that tracks it.
  await files.switchBranch({ name: "origin/shared" }, ctx);
  assert.equal(files.repo.value?.branch, "shared");
  assert.equal(
    await repo.git("rev-parse", "--abbrev-ref", "shared@{upstream}"),
    "origin/shared",
  );

  // A conversation working in the checkout holds off a switch until it stops.
  const working = await f.create("Slow", { projectId: project.id });
  const statuses = expectVariant(
    await f.client.get(ConversationStatus, {}, ctx),
    "owner",
  );
  const id = working.conversationId;
  await until(statuses.statuses, (s) => s[id]?.working === true, ctx);
  await assert.rejects(
    files.switchBranch({ name: "main" }, ctx),
    refused("conversation_busy"),
  );
  assert.equal(files.repo.value?.branch, "shared");
  await working.chat.stop({}, ctx);
  await until(statuses.statuses, (s) => s[id]?.working === false, ctx);
  await files.switchBranch({ name: "main" }, ctx);
  assert.equal(files.repo.value?.branch, "main");
});
