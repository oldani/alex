import assert from "node:assert/strict";
import test from "node:test";
import { access, chmod, mkdir, rm, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { uuidv7 } from "@earendil-works/pi-ai";
import { until } from "@alex/app/v1";
import { createServer } from "#src/server.ts";
import { readConfig } from "#src/config.ts";
import { temporaryHome, clientOf, ctx } from "#support/chord.ts";
import { gitRepo } from "#support/git.ts";
import { Projects } from "#plugins/projects/contract.ts";
import { WorktreeData, Worktrees } from "#plugins/worktrees/contract.ts";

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
  });
  const { client } = await clientOf(server.host);
  const data = await server.host.get(WorktreeData, {}, ctx);
  const worktrees = await client.get(Worktrees, {}, ctx);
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
    create(options: { id?: string; base?: string; branch?: string } = {}) {
      return alex.data.create(
        {
          id: options.id ?? uuidv7(),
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
  const id = uuidv7();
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
  assert.deepEqual(await f.create({ id, branch: "alex/first" }), created);
  await assert.rejects(f.create({ id, branch: "alex/other" }), /already/);
  await until(
    f.alex.worktrees.worktrees,
    (rows) => rows.some((row) => row.id === id && row.state === "ready"),
    ctx,
  );
});

test("an existing or invalid git branch leaves no folder and no row", async (t) => {
  const f = await fixture(t);
  for (const [branch, code] of [
    ["main", /already exists/],
    ["bad..name", /not a valid/],
  ] as const) {
    const id = uuidv7();
    await assert.rejects(f.create({ id, branch }), code);
    assert.equal(await exists(join(f.home, "worktrees", id)), false);
    await assert.rejects(f.alex.data.status({ id }, ctx), /not found/);
  }
  await assert.rejects(f.create({ base: "nope" }), /not found/);
});

test("a git branch based on a remote ref has no upstream", async (t) => {
  const f = await fixture(t);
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

test("remove: confirmed numbers, the git branch, and a folder deleted by hand", async (t) => {
  const f = await fixture(t);
  const { worktrees } = f.alex;
  const zero = { changes: 0, uniqueCommits: 0 };

  const clean = await f.create({ branch: "alex/clean" });
  assert.deepEqual(
    await worktrees.status({ id: clean.worktree.id }, ctx),
    zero,
  );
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
  const removed = await until(
    worktrees.worktrees,
    (rows) =>
      rows.some((r) => r.id === clean.worktree.id && r.state === "removed"),
    ctx,
  );
  assert.ok(removed);
  await assert.rejects(
    worktrees.status({ id: clean.worktree.id }, ctx),
    /not found/,
  );

  const dirty = await f.create({ branch: "alex/dirty" });
  const id = dirty.worktree.id;
  const inTree = (...args: string[]) => f.repo.git("-C", dirty.cwd, ...args);
  await writeFile(join(dirty.cwd, "c.txt"), "c\n");
  await inTree("add", "c.txt");
  await inTree("commit", "-qm", "c");
  await writeFile(join(dirty.cwd, "a.txt"), "changed\n");
  await writeFile(join(dirty.cwd, "new.txt"), "new\n");
  const status = await worktrees.status({ id }, ctx);
  assert.deepEqual(status, { changes: 2, uniqueCommits: 1 });
  await assert.rejects(
    worktrees.remove({ id, deleteBranch: false, confirmed: zero }, ctx),
    (error: Error & { code?: string; details?: unknown }) =>
      error.code === "worktree_changed" &&
      JSON.stringify(error.details) === JSON.stringify(status),
  );
  // Without deleting the git branch, its commits don't count.
  await assert.rejects(
    worktrees.remove(
      { id, deleteBranch: true, confirmed: { changes: 2, uniqueCommits: 0 } },
      ctx,
    ),
    /changed/,
  );
  assert.equal(await exists(dirty.cwd), true);
  assert.deepEqual(
    await worktrees.remove(
      { id, deleteBranch: false, confirmed: { changes: 2, uniqueCommits: 0 } },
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

test("startup keeps a finished checkout, prunes a half-made one, and leaves missing folders", {
  timeout: 60000,
}, async (t) => {
  const f = await fixture(t);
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
  const finished = uuidv7(),
    halfMade = uuidv7();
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
  assert.equal(await f.repo.git("branch", "--list", "alex/half"), "");
  assert.ok(!(await f.repo.git("worktree", "list")).includes(halfMade));
});
