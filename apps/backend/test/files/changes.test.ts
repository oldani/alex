import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { gitRepo, directoryHash } from "#support/git.ts";
import { conversation } from "#support/files.ts";
import { ctx } from "#support/chord.ts";
import { until } from "@alex/app/v1";

test("uncommitted changes follow the agent's tool rounds without touching .git", async (t) => {
  const repo = await gitRepo();
  t.after(() => repo.close());
  const before = await directoryHash(join(repo.path, ".git"));
  const files = await conversation(
    t,
    repo.path,
    "printf 'x\\n' >> a.txt; rm b.txt; printf 'u\\n' > 'u #.txt'",
  );
  const changes = await until(files.changes, (c) => c.length === 3, ctx);
  assert.deepEqual(changes, [
    { path: "a.txt", status: "modified", staged: null, unstaged: "modified" },
    { path: "b.txt", status: "deleted", staged: null, unstaged: "deleted" },
    {
      path: "u #.txt",
      status: "untracked",
      staged: null,
      unstaged: "untracked",
    },
  ]);
  assert.equal(files.repo.value?.branch, "main");
  assert.deepEqual(await files.diff({ path: "a.txt" }, ctx), {
    path: "a.txt",
    old: { kind: "text", text: "a\n" },
    new: { kind: "text", text: "a\nx\n" },
  });
  assert.equal(
    (await files.diff({ path: "a.txt", stage: "unstaged" }, ctx)).new.kind,
    "text",
  );
  assert.equal((await files.diff({ path: "b.txt" }, ctx)).new.kind, "missing");
  assert.equal(
    (await files.diff({ path: "u #.txt" }, ctx)).old.kind,
    "missing",
  );
  assert.equal(
    (await files.log({ skip: 0, limit: 10 }, ctx)).commits.length,
    1,
  );
  assert.equal(await directoryHash(join(repo.path, ".git")), before);
});

test("a conversation in a subfolder sees only that folder, with paths relative to it", async (t) => {
  const repo = await gitRepo();
  t.after(() => repo.close());
  await mkdir(join(repo.path, "sub"));
  await writeFile(join(repo.path, "sub/c.txt"), "c\n");
  await repo.git("add", ".");
  await repo.git("commit", "-qm", "sub");
  const files = await conversation(
    t,
    join(repo.path, "sub"),
    "printf 'x\\n' >> c.txt; printf 'y\\n' >> ../a.txt",
  );
  const changes = await until(files.changes, (c) => c.length > 0, ctx);
  assert.deepEqual(changes, [
    { path: "c.txt", status: "modified", staged: null, unstaged: "modified" },
  ]);
  assert.deepEqual((await files.diff({ path: "c.txt" }, ctx)).old, {
    kind: "text",
    text: "c\n",
  });
  const { commits } = await files.log({ skip: 0, limit: 10 }, ctx);
  assert.deepEqual(
    commits.map((c) => c.subject),
    ["sub"],
  );
  const commit = await files.commit({ hash: commits[0]?.hash ?? "" }, ctx);
  assert.deepEqual(commit.files, [{ path: "c.txt", status: "added" }]);
  // A staged rename into the folder also deletes a file outside it: committing here is refused.
  await repo.git("checkout", "-q", "--", "a.txt");
  await repo.git("mv", "a.txt", "sub/moved.txt");
  await assert.rejects(
    files.createCommit({ message: "Move", all: true }, ctx),
    (error: Error & { code?: string }) =>
      error.code === "commit_failed" && /outside/.test(error.message),
  );
  assert.equal(await repo.git("log", "-1", "--format=%s"), "sub");
});
