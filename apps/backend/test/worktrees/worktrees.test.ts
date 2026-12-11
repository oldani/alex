import assert from "node:assert/strict";
import test from "node:test";
import { access, chmod, mkdir, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { expectGranted, until, type ConversationId } from "@alex/app/v1";
import { createServer } from "#src/server.ts";
import { readConfig } from "#src/config.ts";
import {
  temporaryHome,
  clientOf,
  ctx,
  conversationId,
} from "#support/chord.ts";
import { gitRepo } from "#support/git.ts";
import { Projects } from "#plugins/projects/contract.ts";
import {
  WorktreeData,
  Worktrees,
  WORKTREES_OWNER,
} from "#plugins/worktrees/contract.ts";

const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

async function open(home: string) {
  const server = await createServer(readConfig({ ALEX_HOME: home }), {
    listen: false,
    lock: false,
    fetchModelCatalogs: false,
    missingFolderPollMs: 50,
  });
  const { client } = await clientOf(server.host);
  const data = await server.host.get(WorktreeData, {}, ctx);
  const worktrees = expectGranted(
    await client.get(Worktrees, {}, ctx),
    ...WORKTREES_OWNER,
  );
  const projects = await client.get(Projects, {}, ctx);
  return {
    server,
    data,
    worktrees,
    projects,
    async close() {
      data.release();
      await client.close(ctx);
      await server.close();
    },
  };
}

async function fixture(t: test.TestContext) {
  const temp = await temporaryHome();
  const repo = await gitRepo();
  let alex = await open(temp.home);
  t.after(async () => {
    await alex.close();
    await repo.close();
    await temp.close();
  });
  const project = await alex.projects.add({ path: repo.path }, ctx);
  return {
    home: temp.home,
    repo,
    project,
    get alex() {
      return alex;
    },
    async restart() {
      await alex.close();
      alex = await open(temp.home);
    },
    create(
      options: { id?: ConversationId; base?: string; branch?: string } = {},
    ) {
      return alex.data.create(
        {
          id: options.id ?? conversationId(),
          projectId: project.id,
          worktree: {
            base: options.base ?? "main",
            branch: options.branch ?? `alex/${crypto.randomUUID().slice(0, 8)}`,
          },
        },
        ctx,
      );
    },
  };
}

test("create checks out a new git branch in ALEX_HOME, once per ID", async (t) => {
  const f = await fixture(t);
  const head = await f.repo.git("rev-parse", "HEAD");
  const id = conversationId();
  const created = await f.create({ id, branch: "alex/first" });
  const name = (await f.repo.git("rev-parse", "--show-toplevel"))
    .split("/")
    .pop();
  assert.equal(
    created.worktree.path,
    join(f.home, "worktrees", id, name ?? ""),
  );
  assert.equal(created.cwd, created.worktree.path);
  const inTree = (...args: string[]) =>
    f.repo.git("-C", created.worktree.path, ...args);
  assert.equal(await inTree("symbolic-ref", "--short", "HEAD"), "alex/first");
  assert.equal(await inTree("rev-parse", "HEAD"), head);
  assert.equal(created.created, true);
  assert.deepEqual(await f.create({ id, branch: "alex/first" }), {
    ...created,
    created: false,
  });
  await assert.rejects(f.create({ id, branch: "alex/other" }), /already/);
  await until(
    f.alex.worktrees.worktrees,
    (rows) => rows.some((row) => row.id === id && row.state === "ready"),
    ctx,
  );

  await f.repo.git("remote", "add", "origin", f.repo.path);
  await f.repo.git("fetch", "-q", "origin");
  const { worktree } = await f.create({
    base: "origin/main",
    branch: "alex/remote",
  });
  assert.equal(worktree.base, "origin/main");
  await assert.rejects(
    f.repo.git("config", "branch.alex/remote.merge"),
    /^Error/,
  );
});

test("an existing or invalid git branch leaves no folder and no row", async (t) => {
  const f = await fixture(t);
  for (const [branch, code] of [
    ["main", /already exists/],
    ["bad..name", /not a valid/],
  ] as const) {
    const id = conversationId();
    await assert.rejects(f.create({ id, branch }), code);
    assert.equal(await exists(join(f.home, "worktrees", id)), false);
    await assert.rejects(f.alex.data.status({ id }, ctx), /not found/);
  }
  await assert.rejects(f.create({ base: "nope" }), /not found/);
});

test("remove: confirmed numbers, the git branch, and a folder deleted by hand", async (t) => {
  const f = await fixture(t);
  const { worktrees } = f.alex;
  const zero = { changes: 0, ignored: 0, uniqueCommits: 0 };

  const clean = await f.create({ branch: "alex/clean" });
  assert.deepEqual(await worktrees.status({ id: clean.worktree.id }, ctx), {
    ...zero,
    head: "alex/clean",
  });
  assert.deepEqual(
    await worktrees.remove(
      { id: clean.worktree.id, deleteBranch: true, confirmed: zero },
      ctx,
    ),
    { branchDeleted: true },
  );
  assert.equal(
    await exists(join(f.home, "worktrees", clean.worktree.id)),
    false,
  );
  assert.equal(await f.repo.git("branch", "--list", "alex/clean"), "");
  await until(
    worktrees.worktrees,
    (rows) =>
      rows.some((r) => r.id === clean.worktree.id && r.state === "removed"),
    ctx,
  );
  await assert.rejects(
    worktrees.status({ id: clean.worktree.id }, ctx),
    /not found/,
  );

  const dirty = await f.create({ branch: "alex/dirty" });
  const id = dirty.worktree.id;
  const inTree = (...args: string[]) => f.repo.git("-C", dirty.cwd, ...args);
  await writeFile(join(dirty.cwd, ".gitignore"), ".env\n");
  await writeFile(join(dirty.cwd, "old.txt"), "moved\n");
  await inTree("add", ".gitignore", "old.txt");
  await inTree("commit", "-qm", "ignore");
  // A staged rename counts as one change.
  await inTree("mv", "old.txt", "moved.txt");
  await writeFile(join(dirty.cwd, "a.txt"), "changed\n");
  await writeFile(join(dirty.cwd, "new.txt"), "new\n");
  await writeFile(join(dirty.cwd, ".env"), "SECRET=1\n");
  const status = await worktrees.status({ id }, ctx);
  assert.deepEqual(status, {
    changes: 3,
    ignored: 1,
    uniqueCommits: 1,
    head: "alex/dirty",
  });
  const { head: _head, ...seen } = status;
  await assert.rejects(
    worktrees.remove({ id, deleteBranch: false, confirmed: zero }, ctx),
    (error: Error & { code?: string; details?: unknown }) =>
      error.code === "worktree_changed" &&
      JSON.stringify(error.details) === JSON.stringify(status),
  );
  // An ignored `.env` the owner didn't confirm is refused too.
  await assert.rejects(
    worktrees.remove(
      { id, deleteBranch: false, confirmed: { ...seen, ignored: 0 } },
      ctx,
    ),
    /changed/,
  );
  // Without deleting the git branch, its commits don't count.
  await assert.rejects(
    worktrees.remove(
      { id, deleteBranch: true, confirmed: { ...seen, uniqueCommits: 0 } },
      ctx,
    ),
    /changed/,
  );
  assert.equal(await exists(join(dirty.cwd, ".env")), true);
  assert.deepEqual(
    await worktrees.remove(
      { id, deleteBranch: false, confirmed: { ...seen, uniqueCommits: 0 } },
      ctx,
    ),
    { branchDeleted: false },
  );
  assert.equal(await exists(dirty.cwd), false);
  assert.equal(
    await f.repo.git("branch", "--list", "alex/dirty"),
    "alex/dirty",
  );

  const gone = await f.create({ branch: "alex/gone" });
  await rm(join(f.home, "worktrees", gone.worktree.id), {
    recursive: true,
    force: true,
  });
  await until(
    worktrees.worktrees,
    (rows) => rows.some((r) => r.id === gone.worktree.id && r.missing),
    ctx,
  );
  await worktrees.remove(
    { id: gone.worktree.id, deleteBranch: true, confirmed: zero },
    ctx,
  );
  assert.ok(!(await f.repo.git("worktree", "list")).includes(gone.worktree.id));
});

test("remove refuses a checkout that left its git branch, and keeps a git branch git won't delete", async (t) => {
  const f = await fixture(t);
  const { worktrees } = f.alex;
  const zero = { changes: 0, ignored: 0, uniqueCommits: 0 };
  // A clean detached checkout with a commit no branch holds: the git branch itself has none.
  const detached = await f.create({ branch: "alex/detached" });
  const inTree = (...args: string[]) => f.repo.git("-C", detached.cwd, ...args);
  await inTree("checkout", "-q", "--detach");
  await inTree("commit", "-q", "--allow-empty", "-m", "only here");
  const status = await worktrees.status({ id: detached.worktree.id }, ctx);
  assert.deepEqual(status, { ...zero, head: null });
  await assert.rejects(
    worktrees.remove(
      { id: detached.worktree.id, deleteBranch: true, confirmed: zero },
      ctx,
    ),
    (error: Error & { code?: string }) => error.code === "worktree_moved",
  );
  assert.equal(await exists(detached.cwd), true);

  // Checked out in the main checkout too, the git branch outlives its worktree.
  const shared = await f.create({ branch: "alex/shared" });
  await f.repo.git("checkout", "-q", "--ignore-other-worktrees", "alex/shared");
  const removed = await worktrees.remove(
    { id: shared.worktree.id, deleteBranch: true, confirmed: zero },
    ctx,
  );
  assert.equal(removed.branchDeleted, false);
  assert.match(
    removed.branchKept ?? "",
    /Worktree removed\. Git branch "alex\/shared" was kept/,
  );
  assert.equal(await exists(shared.cwd), false);
  await until(
    worktrees.worktrees,
    (rows) =>
      rows.some((r) => r.id === shared.worktree.id && r.state === "removed"),
    ctx,
  );
});

test("rollback and startup recover unfinished worktrees without deleting the owner's files", async (t) => {
  const f = await fixture(t);
  const fresh = await f.create({ branch: "alex/fresh" });
  await f.alex.data.rollback({ id: fresh.worktree.id }, ctx);
  assert.equal(
    await exists(join(f.home, "worktrees", fresh.worktree.id)),
    false,
  );
  assert.equal(await f.repo.git("branch", "--list", "alex/fresh"), "");
  const used = await f.create({ branch: "alex/used" });
  await writeFile(join(used.cwd, "work.txt"), "work\n");
  await f.alex.data.rollback({ id: used.worktree.id }, ctx);
  assert.equal(await exists(join(used.cwd, "work.txt")), true);
  assert.equal(
    (await f.alex.worktrees.status({ id: used.worktree.id }, ctx)).changes,
    1,
  );

  const missing = await f.create({ branch: "alex/missing" });
  // A post-checkout hook that waits holds each create after git made its checkout, like a crash there.
  const release = join(f.home, "release");
  const hook = join(f.repo.path, ".git", "hooks", "post-checkout");
  await mkdir(join(f.repo.path, ".git", "hooks"), { recursive: true });
  await writeFile(
    hook,
    `#!/bin/sh\nfor i in $(seq 1 200); do [ -f "${release}" ] && exit 0; sleep 0.05; done\n`,
  );
  await chmod(hook, 0o755);
  const finished = conversationId(),
    halfMade = conversationId();
  const pending = [
    f.create({ id: finished, branch: "alex/finished" }),
    f.create({ id: halfMade, branch: "alex/half" }),
  ].map((p) => p.catch(() => undefined));
  const checkout = (id: string) =>
    join(f.home, "worktrees", id, basename(f.repo.path));
  for (const id of [finished, halfMade])
    for (let i = 0; !(await exists(join(checkout(id), "a.txt"))); i++) {
      if (i > 200) assert.fail("no checkout");
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  const closing = f.alex.close();
  await writeFile(release, "");
  await closing;
  await Promise.all(pending);
  await rm(hook);
  // Git never finished this one: only its metadata and git branch remain.
  await rm(checkout(halfMade), { recursive: true, force: true });
  await rm(join(f.home, "worktrees", missing.worktree.id), {
    recursive: true,
    force: true,
  });
  await f.restart();
  const rows = await until(
    f.alex.worktrees.worktrees,
    (rows) =>
      rows.some((r) => r.id === finished) &&
      rows.some((r) => r.id === missing.worktree.id && r.missing),
    ctx,
  );
  assert.equal(rows.find((r) => r.id === finished)?.state, "ready");
  assert.equal(
    rows.some((r) => r.id === halfMade),
    false,
  );
  // That the git branch exists doesn't prove Alex made it: it stays.
  assert.ok(await f.repo.git("show-ref", "--verify", "refs/heads/alex/half"));
  // The catalog can report the missing folder before git's prune finishes.
  for (
    let i = 0;
    (await f.repo.git("worktree", "list")).includes(halfMade);
    i++
  ) {
    if (i > 100) assert.fail("Half-made worktree was not pruned");
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
});

test("an admission in progress holds off a removal, and a removed worktree admits nothing", async (t) => {
  const f = await fixture(t);
  const zero = { changes: 0, ignored: 0, uniqueCommits: 0 };
  const { worktree } = await f.create({ branch: "alex/admitted" });
  const { lease } = await f.alex.data.admit({ id: worktree.id }, ctx);
  await assert.rejects(
    f.alex.worktrees.remove(
      { id: worktree.id, deleteBranch: false, confirmed: zero },
      ctx,
    ),
    (error: Error & { code?: string }) => error.code === "worktree_busy",
  );
  await f.alex.data.endAdmission({ id: worktree.id, lease }, ctx);
  await f.alex.worktrees.remove(
    { id: worktree.id, deleteBranch: false, confirmed: zero },
    ctx,
  );
  await assert.rejects(
    f.alex.data.admit({ id: worktree.id }, ctx),
    (error: Error & { code?: string }) => error.code === "worktree_removed",
  );
});
