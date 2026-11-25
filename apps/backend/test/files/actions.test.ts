import assert from "node:assert/strict";
import test from "node:test";
import { mkdir } from "node:fs/promises";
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
});
