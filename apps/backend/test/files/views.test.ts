import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { writeFile, symlink } from "node:fs/promises";
import { workerFixture } from "#support/workers.ts";
import { ctx } from "#support/chord.ts";
import { until } from "@alex/app/v1";
import { ConversationFiles } from "#plugins/files/contract.ts";

test("files and bounded reads work without git, with path and symlink boundaries", async (t) => {
  const f = await workerFixture({
    tokensPerSecond: 1000,
    responses: '[fauxAssistantMessage("Hello"),fauxAssistantMessage("Title")]',
  });
  t.after(() => f.close());
  const { chat, conversationId } = await f.create();
  const cwd = chat.meta.value.cwd;
  await writeFile(join(cwd, "hello #.txt"), "hello\n");
  await writeFile(join(cwd, "binary.bin"), Buffer.from([0, 1, 2]));
  await writeFile(join(cwd, "large.txt"), Buffer.alloc(2 * 1024 * 1024));
  await symlink(f.home, join(cwd, "outside"));
  const files = await f.client.get(
    ConversationFiles,
    { conversation: conversationId, watch: false },
    ctx,
  );
  if (files.variant !== "owner") throw new Error("Owner required");
  assert.equal(files.repo.value, null);
  assert.deepEqual(files.changes.value, []);
  assert.ok((await files.files({}, ctx)).paths.includes("hello #.txt"));
  assert.deepEqual(await files.read({ path: "hello #.txt" }, ctx), {
    kind: "text",
    text: "hello\n",
  });
  assert.equal((await files.read({ path: "binary.bin" }, ctx)).kind, "binary");
  assert.equal((await files.read({ path: "large.txt" }, ctx)).kind, "tooLarge");
  for (const path of [
    "..",
    "/etc/passwd",
    ".git/config",
    "a/../b",
    "outside/auth.json",
    "outside/missing/deep.txt",
  ]) {
    await assert.rejects(
      files.read({ path }, ctx),
      /Invalid file path|leaves the conversation folder/,
    );
  }
  assert.deepEqual(await files.read({ path: "missing.txt" }, ctx), {
    kind: "missing",
  });
  // Deleting is bounded like reading: nothing outside the folder or in `.git` can go.
  for (const path of [
    ".git/config",
    "../x",
    "/etc/hosts",
    "outside",
    "outside/auth.json",
  ])
    await assert.rejects(
      files.remove({ path }, ctx),
      /Invalid file path|leaves the conversation folder/,
      `remove refuses ${path}, which is outside the folder's boundary`,
    );
});

test("a watched folder without git follows edits made outside the agent", async (t) => {
  const f = await workerFixture({
    tokensPerSecond: 1000,
    responses: '[fauxAssistantMessage("Hello"),fauxAssistantMessage("Title")]',
  });
  t.after(() => f.close());
  const { chat, conversationId } = await f.create();
  const files = await f.client.get(
    ConversationFiles,
    { conversation: conversationId, watch: true },
    ctx,
  );
  if (files.variant !== "owner") throw new Error("Owner required");
  const before = await until(files.revision, (r) => r > 0, ctx);
  await writeFile(join(chat.meta.value.cwd, "outside.txt"), "x\n");
  await until(files.revision, (r) => r > before, ctx);
  assert.ok((await files.files({}, ctx)).paths.includes("outside.txt"));
});
