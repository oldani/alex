import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { appendFile, writeFile } from "node:fs/promises";
import { gitRepo } from "#support/git.ts";
import { conversation } from "#support/files.ts";
import { ctx } from "#support/chord.ts";
import { until } from "@alex/app/v1";

test("a watched folder follows edits and commits, and commits show their files and diffs", async (t) => {
  const repo = await gitRepo();
  t.after(() => repo.close());
  const files = await conversation(t, repo.path, undefined, true);
  await appendFile(join(repo.path, "a.txt"), "owner\n");
  await writeFile(join(repo.path, "staged.txt"), "s\n");
  await repo.git("add", "staged.txt");
  await until(
    files.changes,
    (changes) =>
      changes.length === 2 &&
      changes.some(
        (change) => change.path === "staged.txt" && change.status === "added",
      ),
    ctx,
  );
  assert.deepEqual(files.changes.value, [
    { path: "a.txt", status: "modified", staged: null, unstaged: "modified" },
    { path: "staged.txt", status: "added", staged: "added", unstaged: null },
  ]);
  await repo.git("commit", "-qam", "second");
  await until(files.changes, (c) => c.length === 0, ctx);

  const newest = await files.log({ skip: 0, limit: 1 }, ctx);
  assert.equal(newest.commits[0]?.subject, "second");
  assert.equal(newest.more, true);
  const older = await files.log({ skip: 1, limit: 1 }, ctx);
  assert.equal(older.commits[0]?.subject, "initial");
  assert.equal(older.more, false);

  const second = newest.commits[0]?.hash ?? "";
  const detail = await files.commit({ hash: second }, ctx);
  assert.equal(detail.message, "second");
  assert.deepEqual(detail.files, [
    { path: "a.txt", status: "modified" },
    { path: "staged.txt", status: "added" },
  ]);
  assert.deepEqual(await files.diff({ path: "a.txt", commit: second }, ctx), {
    path: "a.txt",
    old: { kind: "text", text: "a\n" },
    new: { kind: "text", text: "a\nowner\n" },
  });

  const root = older.commits[0]?.short ?? "";
  assert.deepEqual((await files.commit({ hash: root }, ctx)).files, [
    { path: "a.txt", status: "added" },
    { path: "b.txt", status: "added" },
  ]);
  const created = await files.diff({ path: "b.txt", commit: root }, ctx);
  assert.equal(created.old.kind, "missing");
  assert.deepEqual(created.new, { kind: "text", text: "b\n" });
  await assert.rejects(
    files.commit({ hash: "deadbeef" }, ctx),
    /Commit not found/,
  );
});
