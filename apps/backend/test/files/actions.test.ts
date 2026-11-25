import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { until } from "@alex/app/v1";
import { gitRepo } from "#support/git.ts";
import { conversation } from "#support/files.ts";
import { ctx } from "#support/chord.ts";

const code = (expected: string) => (error: Error & { code?: string }) =>
  error.code === expected;

test("the owner deletes, stages, unstages, discards, and commits in a conversation's folder", async (t) => {
  const repo = await gitRepo();
  t.after(() => repo.close());
  const files = await conversation(t, repo.path, "printf 'u\\n' > u.txt");
  // Every write replies after a refresh; removing a missing file changes nothing else.
  const refresh = () => files.remove({ path: "missing.txt" }, ctx);
  const change = (path: string) =>
    files.changes.value.find((c) => c.path === path);
  await until(files.changes, (c) => c.some((x) => x.path === "u.txt"), ctx);

  // Deleting: a tracked file shows as deleted, an untracked one disappears.
  await files.remove({ path: "a.txt" }, ctx);
  assert.deepEqual(
    files.changes.value.find((c) => c.path === "a.txt"),
    { path: "a.txt", status: "deleted", staged: null, unstaged: "deleted" },
  );
  await files.remove({ path: "u.txt" }, ctx);
  assert.equal(
    files.changes.value.some((c) => c.path === "u.txt"),
    false,
  );
  await mkdir(join(repo.path, "folder"));
  await assert.rejects(files.remove({ path: "folder" }, ctx), code("invalid"));
  await files.remove({ path: "missing.txt" }, ctx);

  // Staging and unstaging move each part between the index and the disk.
  await writeFile(join(repo.path, "b.txt"), "staged\n");
  await files.stage({ paths: ["b.txt"] }, ctx);
  assert.deepEqual(change("b.txt"), {
    path: "b.txt",
    status: "modified",
    staged: "modified",
    unstaged: null,
  });
  await writeFile(join(repo.path, "b.txt"), "on disk\n");
  await refresh();
  assert.equal(change("b.txt")?.staged, "modified");
  assert.deepEqual(
    (await files.diff({ path: "b.txt", stage: "staged" }, ctx)).new,
    { kind: "text", text: "staged\n" },
  );
  assert.deepEqual(
    (await files.diff({ path: "b.txt", stage: "unstaged" }, ctx)).new,
    { kind: "text", text: "on disk\n" },
  );
  await files.unstage({ paths: ["b.txt"] }, ctx);
  assert.deepEqual(change("b.txt"), {
    path: "b.txt",
    status: "modified",
    staged: null,
    unstaged: "modified",
  });
  await writeFile(join(repo.path, "new.txt"), "new\n");
  await files.stage({ paths: ["a.txt", "new.txt"] }, ctx);
  assert.equal(change("a.txt")?.staged, "deleted");
  assert.deepEqual(change("new.txt"), {
    path: "new.txt",
    status: "added",
    staged: "added",
    unstaged: null,
  });
  await files.unstage({ paths: ["a.txt", "new.txt"] }, ctx);
  assert.deepEqual(
    [change("a.txt")?.unstaged, change("new.txt")?.status],
    ["deleted", "untracked"],
  );
  // Paths are literal: `*.txt` names one file, not a glob.
  await writeFile(join(repo.path, "*.txt"), "star\n");
  await files.stage({ paths: ["*.txt"] }, ctx);
  assert.deepEqual(
    files.changes.value.filter((c) => c.staged).map((c) => c.path),
    ["*.txt"],
  );
  await files.unstage({ paths: ["*.txt"] }, ctx);

  // Discarding puts unstaged changes back to the index, and untracked files are deleted.
  await writeFile(join(repo.path, "b.txt"), "staged\n");
  await files.stage({ paths: ["b.txt"] }, ctx);
  await writeFile(join(repo.path, "b.txt"), "on disk\n");
  await files.discard({ paths: ["b.txt", "new.txt"] }, ctx);
  assert.equal(await readFile(join(repo.path, "b.txt"), "utf8"), "staged\n");
  assert.deepEqual(
    [change("b.txt")?.staged, change("b.txt")?.unstaged, change("new.txt")],
    ["modified", null, undefined],
  );
  // A staged new file edited or deleted on disk goes back to its staged version.
  await writeFile(join(repo.path, "added.txt"), "added\n");
  await writeFile(join(repo.path, "gone.txt"), "gone\n");
  await files.stage({ paths: ["added.txt", "gone.txt"] }, ctx);
  await writeFile(join(repo.path, "added.txt"), "edited\n");
  await rm(join(repo.path, "gone.txt"));
  await files.discard({ paths: ["added.txt", "gone.txt"] }, ctx);
  assert.equal(await readFile(join(repo.path, "added.txt"), "utf8"), "added\n");
  assert.equal(await readFile(join(repo.path, "gone.txt"), "utf8"), "gone\n");
  assert.deepEqual(
    [change("added.txt")?.unstaged, change("gone.txt")?.unstaged],
    [null, null],
  );
  await repo.git("reset", "-q", "--hard");
  await repo.git("clean", "-fq");
  await refresh();
  assert.deepEqual(files.changes.value, []);
  // A conflict is resolved by staging, never discarded.
  await repo.git("checkout", "-qb", "side");
  await writeFile(join(repo.path, "b.txt"), "side\n");
  await repo.git("commit", "-qam", "side");
  await repo.git("checkout", "-q", "main");
  await writeFile(join(repo.path, "b.txt"), "main\n");
  await repo.git("commit", "-qam", "main");
  await assert.rejects(repo.git("merge", "-q", "side"));
  await refresh();
  assert.equal(change("b.txt")?.status, "conflicted");
  await assert.rejects(
    files.discard({ paths: ["b.txt"] }, ctx),
    code("invalid"),
  );
  await repo.git("merge", "--abort");

  // Committing what is staged; Commit all is covered by the project preview test.
  await assert.rejects(
    files.createCommit({ message: "Nothing" }, ctx),
    code("nothing_to_commit"),
  );
  await writeFile(join(repo.path, "two.txt"), "two\n");
  // Commit all is chosen while nothing is staged: staging since then refuses it.
  await files.stage({ paths: ["two.txt"] }, ctx);
  await assert.rejects(
    files.createCommit({ message: "Two", all: true }, ctx),
    code("commit_failed"),
  );
  // The repository's empty name wins over any global one.
  await repo.git("config", "user.name", "");
  await assert.rejects(
    files.createCommit({ message: "Two" }, ctx),
    code("git_identity_missing"),
  );
  await repo.git("config", "user.name", "Alex test");
  const { hash } = await files.createCommit({ message: "Two" }, ctx);
  assert.deepEqual(files.changes.value, []);
  assert.equal(hash, await repo.git("rev-parse", "HEAD"));
  assert.equal(
    (await files.log({ skip: 0, limit: 1 }, ctx)).commits[0]?.subject,
    "Two",
  );

  // Before the first commit, unstaging takes a file out of the index.
  await repo.git("checkout", "-q", "--orphan", "fresh");
  await repo.git("rm", "-rq", "--cached", ".");
  await files.stage({ paths: ["b.txt"] }, ctx);
  assert.equal(change("b.txt")?.staged, "added");
  await files.unstage({ paths: ["b.txt"] }, ctx);
  assert.equal(change("b.txt")?.status, "untracked");
});
