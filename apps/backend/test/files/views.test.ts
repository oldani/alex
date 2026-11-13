import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { writeFile, appendFile, symlink } from "node:fs/promises";
import { workerFixture } from "../support/workers.ts";
import { gitRepo } from "../support/git.ts";
import { ctx } from "../support/chord.ts";
import { until } from "@alex/app/v1";
import { Projects } from "../../plugins/projects/contract.ts";
import { ConversationFiles } from "../../plugins/files/contract.ts";

test("conversation diffs follow disk, historical diffs stay frozen, and idle edits are not attributed", {
  timeout: 25000,
}, async (t) => {
  const repo = await gitRepo();
  t.after(() => repo.close());
  const f = await workerFixture({
    tokensPerSecond: 1000,
    responses: `[
    fauxAssistantMessage(fauxToolCall("bash",{command:"printf 'step\\n' >> a.txt; printf 'new\\n' > new.txt; rm b.txt"}),{stopReason:"toolUse"}),
    fauxAssistantMessage("Done"),fauxAssistantMessage("Title"),
    fauxAssistantMessage(fauxToolCall("bash",{command:"git show HEAD:a.txt > a.txt"}),{stopReason:"toolUse"}),
    fauxAssistantMessage("Reverted")
  ]`,
  });
  t.after(() => f.close());
  const projects = await f.client.get(Projects, {}, ctx);
  if (projects.variant !== "owner") throw new Error("Owner required");
  const p = await projects.add({ path: repo.path }, ctx);
  const { chat, conversationId } = await f.create("Make changes", {
    projectId: p.id,
  });
  const files = await f.client.get(
    ConversationFiles,
    { conversation: conversationId },
    ctx,
  );
  if (files.variant !== "owner") throw new Error("Owner required");
  const steps = await until(files.steps, (s) => s.length === 1, ctx);
  const step = steps[0];
  assert.ok(step);
  const created = await files.diff(
    { path: "new.txt", view: { kind: "conversation" } },
    ctx,
  );
  assert.equal(created.old.kind, "missing");
  assert.equal(
    (await files.diff({ path: "b.txt", view: { kind: "conversation" } }, ctx))
      .new.kind,
    "missing",
  );
  await until(chat.meta, (m) => m.title === "Title", ctx);
  await until(chat.view, (v) => !v.docs["pi.live"]?.run, ctx);
  await appendFile(join(repo.path, "a.txt"), "owner\n");
  await writeFile(join(repo.path, "idle.txt"), "not by agent\n");
  await until(
    files.changes,
    (c) => c.some((f) => f.path === "a.txt" && f.additions === 2),
    ctx,
  );
  assert.deepEqual(
    (await files.diff({ path: "a.txt", view: { kind: "conversation" } }, ctx))
      .new,
    { kind: "text", text: "a\nstep\nowner\n" },
  );
  const revision = files.revision.value;
  await writeFile(join(repo.path, "a.txt"), "a\nstep\nreplacement\n");
  await until(files.revision, (value) => value > revision, ctx);
  assert.deepEqual(
    (await files.diff({ path: "a.txt", view: { kind: "conversation" } }, ctx))
      .new,
    { kind: "text", text: "a\nstep\nreplacement\n" },
  );
  const frozen = await files.diff(
    { path: "a.txt", view: { kind: "turn", turn: step.turn } },
    ctx,
  );
  assert.deepEqual(frozen.new, { kind: "text", text: "a\nstep\n" });
  await chat.send({ content: "Revert a", requestId: crypto.randomUUID() }, ctx);
  await until(files.steps, (s) => s.length === 2, ctx);
  assert.deepEqual(files.changes.value.map((c) => c.path).sort(), [
    "b.txt",
    "new.txt",
  ]);
  const batch = await files.diffs({ view: { kind: "conversation" } }, ctx);
  assert.equal(batch.files.length, 2);
  assert.deepEqual(batch.more, []);
});

test("files and bounded reads work without git, with path and symlink boundaries", {
  timeout: 20000,
}, async (t) => {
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
    { conversation: conversationId },
    ctx,
  );
  if (files.variant !== "owner") throw new Error("Owner required");
  assert.equal(files.repo.value, null);
  assert.deepEqual(files.steps.value, []);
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
  await assert.rejects(
    files.read({ path: "missing.txt" }, ctx),
    /File not found/,
  );
});
