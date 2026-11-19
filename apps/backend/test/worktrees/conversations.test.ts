import assert from "node:assert/strict";
import test from "node:test";
import { access, mkdir, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { expectVariant, until } from "@alex/app/v1";
import { ctx } from "#support/chord.ts";
import { gitRepo } from "#support/git.ts";
import { workerFixture } from "#support/workers.ts";
import { Projects } from "#plugins/projects/contract.ts";
import { ConversationFiles } from "#plugins/files/contract.ts";
import { ConversationStatus } from "#plugins/status/contract.ts";
import { Worktrees } from "#plugins/worktrees/contract.ts";
import { worktreeSection } from "#plugins/worktrees/worker.ts";
import type { EntryRecord } from "@earendil-works/pi-durable";

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

async function setup(
  t: test.TestContext,
  options: Parameters<typeof workerFixture>[0],
) {
  const repo = await gitRepo();
  const f = await workerFixture(options);
  t.after(async () => {
    await f.close();
    await repo.close();
  });
  const projects = await f.client.get(Projects, {}, ctx);
  const worktrees = expectVariant(
    await f.client.get(Worktrees, {}, ctx),
    "owner",
  );
  return { f, repo, projects, worktrees };
}

test("a conversation in a worktree works on its own git branch, and outlives deletion", {
  timeout: 60000,
}, async (t) => {
  const { f, repo, projects, worktrees } = await setup(t, {
    tokensPerSecond: 1000,
    responses: `[fauxAssistantMessage(fauxToolCall("bash",{command:"printf 'x\\\\n' >> a.txt"}),{stopReason:"toolUse"}),fauxAssistantMessage("Done"),fauxAssistantMessage("Title")]`,
  });
  const project = await projects.add({ path: repo.path }, ctx);
  const {
    conversationId: id,
    chat,
    transcript,
  } = await f.create("Work", {
    projectId: project.id,
    worktree: { base: "main", branch: "alex/work" },
  });
  const { cwd } = await f.list.get({ id }, ctx);
  assert.ok(cwd.startsWith(join(f.home, "worktrees", id)));
  // An edit in the main checkout isn't the conversation's.
  await writeFile(join(repo.path, "b.txt"), "main checkout\n");
  const files = await f.client.get(
    ConversationFiles,
    { conversation: id, watch: false },
    ctx,
  );
  if (files.variant !== "owner") throw new Error("Owner required");
  const changes = await until(files.changes, (c) => c.length > 0, ctx);
  assert.deepEqual(changes, [{ path: "a.txt", status: "modified" }]);
  assert.equal(files.repo.value?.branch, "alex/work");
  assert.equal(await repo.git("status", "--porcelain"), "M b.txt");

  await until(
    transcript.view,
    (v) =>
      !v.docs["pi.live"]?.run &&
      v.entries.some((e) => e.model?.some((m) => m.role === "assistant")),
    ctx,
  );
  const items = (
    await transcript.entries({ order: "ascending", limit: 200 }, ctx)
  ).items as EntryRecord[];
  const system = items
    .flatMap((e) => e.model ?? [])
    .find((m) => m.role === "system");
  assert.ok(system?.role === "system");
  assert.equal(
    system.sections?.worktree,
    `<worktree>\n${worktreeSection(cwd, "alex/work", project.path)}\n</worktree>`,
  );
  await chat.configure({ settled: true }, ctx);
  assert.deepEqual(await f.list.deleteSettled({}, ctx), { deleted: 1 });
  assert.equal(await exists(cwd), true);
  assert.equal(
    worktrees.worktrees.value.find((w) => w.id === id)?.state,
    "ready",
  );
});

test("worktrees: subfolders, the project folder by default, rollback, and a busy conversation", {
  timeout: 60000,
}, async (t) => {
  const { f, repo, projects, worktrees } = await setup(t, {
    tokensPerSecond: 1,
  });
  await mkdir(join(repo.path, "sub"));
  await writeFile(join(repo.path, "sub", "c.txt"), "c\n");
  await repo.git("add", ".");
  await repo.git("commit", "-qm", "sub");
  const sub = await projects.add({ path: join(repo.path, "sub") }, ctx);
  const plain = await projects.add({ path: repo.path }, ctx);

  const inFolder = await f.create("Plain", { projectId: plain.id });
  assert.equal(
    (await f.list.get({ id: inFolder.conversationId }, ctx)).cwd,
    plain.path,
  );
  await assert.rejects(
    worktrees.status({ id: inFolder.conversationId }, ctx),
    /not found/,
  );

  await assert.rejects(
    f.create("Unknown model", {
      projectId: plain.id,
      modelId: "missing",
      worktree: { base: "main", branch: "alex/failed" },
    }),
  );
  assert.equal(await repo.git("branch", "--list", "alex/failed"), "");
  assert.ok(!(await repo.git("worktree", "list")).includes("worktrees"));

  const working = await f.create("Slow", {
    projectId: sub.id,
    worktree: { base: "main", branch: "alex/sub" },
  });
  const id = working.conversationId;
  const { cwd } = await f.list.get({ id }, ctx);
  assert.equal(cwd, join(f.home, "worktrees", id, basename(repo.path), "sub"));
  const statuses = await f.client.get(ConversationStatus, {}, ctx);
  if (statuses.variant !== "owner") throw new Error("Owner required");
  await until(statuses.statuses, (s) => s[id]?.working === true, ctx);
  await assert.rejects(
    worktrees.remove(
      {
        id,
        deleteBranch: false,
        confirmed: { changes: 0, ignored: 0, uniqueCommits: 0 },
      },
      ctx,
    ),
    /Stop it first/,
  );
  await working.chat.stop({}, ctx);
  await until(statuses.statuses, (s) => s[id]?.working === false, ctx);
  await worktrees.remove(
    {
      id,
      deleteBranch: true,
      confirmed: { changes: 0, ignored: 0, uniqueCommits: 0 },
    },
    ctx,
  );
  // A page that still holds the conversation can't send to it: the worker refuses the input.
  const chat = expectVariant(working.chat, "owner");
  await assert.rejects(
    chat.send(
      { content: "After removal", requestId: "late", whenBusy: "steer" },
      ctx,
    ),
    (error: Error & { code?: string }) => error.code === "worktree_removed",
  );
});
