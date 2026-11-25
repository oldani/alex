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
import {
  sharedWorktreeSection,
  worktreeSection,
} from "#plugins/worktrees/worker.ts";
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

/** The `worktree` section of the transcript's first system prompt, once it is there. */
async function worktreePrompt(
  transcript: Awaited<
    ReturnType<Awaited<ReturnType<typeof workerFixture>>["transcript"]>
  >,
) {
  await until(
    transcript.view,
    (v) => v.entries.some((e) => e.model?.some((m) => m.role === "system")),
    ctx,
  );
  const items = (
    await transcript.entries({ order: "ascending", limit: 200 }, ctx)
  ).items as EntryRecord[];
  const system = items
    .flatMap((e) => e.model ?? [])
    .find((m) => m.role === "system");
  return system?.role === "system" ? system.sections?.worktree : undefined;
}

test("a conversation in a worktree works on its own git branch, and outlives deletion", async (t) => {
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
  assert.deepEqual(changes, [
    { path: "a.txt", status: "modified", staged: null, unstaged: "modified" },
  ]);
  assert.equal(files.repo.value?.branch, "alex/work");
  assert.equal(await repo.git("status", "--porcelain"), "M b.txt");

  await until(
    transcript.view,
    (v) =>
      !v.docs["pi.live"]?.run &&
      v.entries.some((e) => e.model?.some((m) => m.role === "assistant")),
    ctx,
  );
  assert.equal(
    await worktreePrompt(transcript),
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

test("worktrees: subfolders, the project folder by default, rollback, a busy conversation, and sharing", async (t) => {
  const { f, repo, projects, worktrees } = await setup(t, {
    gated: true,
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
  // A second conversation works in the same worktree, on the same git branch.
  const sharer = await f.create("Review", {
    projectId: sub.id,
    checkout: id,
  });
  const other = sharer.conversationId;
  assert.equal((await f.list.get({ id: other }, ctx)).cwd, cwd);
  // A conversation in the sharer's folder (a review of a review) shares the same worktree.
  const second = await f.create("Second review", {
    projectId: sub.id,
    checkout: other,
  });
  assert.equal(
    await worktreePrompt(sharer.transcript),
    `<worktree>\n${sharedWorktreeSection(cwd, "alex/sub", plain.path)}\n</worktree>`,
  );
  // A scratch folder can't be shared, nor a checkout from another project.
  const scratch = await f.create("Scratch");
  for (const [projectId, checkout] of [
    [null, scratch.conversationId],
    [plain.id, id],
  ] as const)
    await assert.rejects(
      f.create("Refused", { ...(projectId ? { projectId } : {}), checkout }),
      (error: Error & { code?: string }) => error.code === "invalid",
    );

  const statuses = await f.client.get(ConversationStatus, {}, ctx);
  if (statuses.variant !== "owner") throw new Error("Owner required");
  const remove = () =>
    worktrees.remove(
      {
        id,
        deleteBranch: true,
        confirmed: { changes: 0, ignored: 0, uniqueCommits: 0 },
      },
      ctx,
    );
  await until(statuses.statuses, (s) => s[id]?.working === true, ctx);
  await assert.rejects(remove(), /Stop it first/);
  await working.chat.stop({}, ctx);
  await until(statuses.statuses, (s) => s[id]?.working === false, ctx);
  // The sharer still works there: the worktree stays.
  await until(statuses.statuses, (s) => s[other]?.working === true, ctx);
  await assert.rejects(remove(), /Stop it first/);
  await sharer.chat.stop({}, ctx);
  await until(statuses.statuses, (s) => s[other]?.working === false, ctx);
  const last = second.conversationId;
  await until(statuses.statuses, (s) => s[last]?.working === true, ctx);
  await assert.rejects(remove(), /Stop it first/);
  await second.chat.stop({}, ctx);
  await until(statuses.statuses, (s) => s[last]?.working === false, ctx);
  await remove();
  // A page that still holds any of them can't send to it: the worker refuses the input.
  for (const each of [working, sharer, second])
    await assert.rejects(
      expectVariant(each.chat, "owner").send(
        { content: "After removal", requestId: "late", whenBusy: "steer" },
        ctx,
      ),
      (error: Error & { code?: string }) => error.code === "worktree_removed",
    );
});
