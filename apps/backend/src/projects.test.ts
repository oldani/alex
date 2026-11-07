import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, rename, stat, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type {
  GitStatus,
  Project,
  ProjectBranches,
  ServerMessage,
} from "@alex/protocol";
import { createEnvironments } from "./env/environments.js";
import { createGit, parseStatus } from "./projects/git.js";
import { testApp } from "./testing/test-app.js";

test("git status parsing handles tracking counts and rename filenames safely", () => {
  const status = parseStatus(
    [
      "# branch.oid 0123456789abcdef",
      "# branch.head main",
      "# branch.ab +2 -3",
      "2 R. rename-data",
      "# branch.head fake-name",
      "",
    ].join("\0"),
  );
  assert.deepEqual(status, {
    head: "0123456",
    branch: "main",
    ahead: 2,
    behind: 3,
    dirty: true,
  });
});

test("missing git is treated as a folder", async () => {
  const environments = createEnvironments(() => {});
  const git = createGit({
    ...environments.hostEnv,
    exec: async () => ({
      ok: false,
      error: {
        name: "ExecutionError",
        message: "not installed",
        code: "spawn_error",
      },
    }),
  });
  try {
    assert.equal(await git.detect("/"), null);
  } finally {
    environments.close();
  }
});

test("projects persist, reject canonical duplicates, publish writes, and never delete folders", async (t) => {
  const fixture = await testApp();
  t.after(() => fixture.cleanup());
  const { app, home } = fixture;
  const path = join(home, "plain");
  await mkdir(path);
  await symlink(path, join(home, "alias"));
  const ws = await app.injectWS("/api/socket", {
    headers: { host: "localhost", origin: "http://localhost" },
  });
  t.after(() => ws.terminate());
  const snapshots: Project[][] = [];
  ws.on("message", (data) => {
    const message: ServerMessage = JSON.parse(data.toString());
    if (message.t === "value") snapshots.push(message.value as Project[]);
  });
  ws.send(
    JSON.stringify({ t: "sub", id: "projects", topic: { kind: "projects" } }),
  );
  const added = await app.inject({
    method: "POST",
    url: "/api/projects",
    payload: { path },
    headers: { origin: "http://localhost" },
  });
  assert.equal(added.statusCode, 201);
  const project = added.json<Project>();
  assert.equal(project.kind, "folder");
  assert.equal(project.name, "plain");
  assert.equal(project.missing, false);
  for (const duplicate of [path, join(home, "alias")]) {
    const response = await app.inject({
      method: "POST",
      url: "/api/projects",
      payload: { path: duplicate },
      headers: { origin: "http://localhost" },
    });
    assert.equal(response.statusCode, 409);
    assert.equal(response.json().error.projectId, project.id);
  }
  assert.equal(
    (
      await app.inject({
        method: "POST",
        url: "/api/projects",
        payload: { path: join(home, "absent") },
        headers: { origin: "http://localhost" },
      })
    ).statusCode,
    422,
  );
  assert.equal(
    (
      await app.inject({
        method: "PATCH",
        url: `/api/projects/${project.id}`,
        payload: { name: "  " },
        headers: { origin: "http://localhost" },
      })
    ).statusCode,
    400,
  );
  await app.projects.rename(project.id, "Renamed");
  await app.projects.touch(project.id);
  assert.ok((await app.projects.list())[0]?.lastUsedAt);
  assert.equal(
    (await app.inject(`/api/projects/${project.id}/git`)).json().error.code,
    "not_git",
  );
  const reopened = await testApp({ home });
  assert.equal((await reopened.app.projects.list())[0]?.name, "Renamed");
  await reopened.cleanup();
  await rename(path, `${path}-moved`);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 10_001 });
  assert.equal((await app.projects.list())[0]?.missing, true);
  await assert.rejects(app.projects.requireAvailable(project.id), {
    code: "project_missing",
  });
  await app.projects.remove(project.id);
  assert.equal((await stat(`${path}-moved`)).isDirectory(), true);
  assert.equal(
    (await app.inject(`/api/projects/${project.id}/git`)).json().error.code,
    "project_not_found",
  );
  const deadline = Date.now() + 1000;
  while (snapshots.at(-1)?.length !== 0 || snapshots.length < 4) {
    if (Date.now() > deadline) assert.fail("Missing project topic updates");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
});

test("git detection includes nested projects, clean/dirty/detached states and branch lists", async (t) => {
  const fixture = await testApp();
  t.after(() => fixture.cleanup());
  const { app, home } = fixture;
  const path = join(home, "repo");
  await mkdir(path);
  const envs = createEnvironments(() => {});
  t.after(() => envs.close());
  async function git(...args: string[]) {
    const result = await envs.hostEnv.exec(
      ["git", ...args],
      { cwd: path },
      BACKGROUND_CONTEXT,
    );
    assert.ok(result.ok && result.value.exitCode === 0);
  }
  const project = await app.projects.add(path);
  await git("init", "-b", "main");
  await git(
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.com",
    "commit",
    "--allow-empty",
    "-m",
    "initial",
  );
  const get = async () =>
    (await app.inject(`/api/projects/${project.id}/git`)).json<GitStatus>();
  assert.deepEqual(await get(), {
    branch: "main",
    head: (await get()).head,
    dirty: false,
  });
  assert.equal((await app.projects.list())[0]?.kind, "git");
  await mkdir(join(path, "package"));
  const nested = await app.projects.add(join(path, "package"));
  assert.equal(nested.kind, "git");
  assert.equal(nested.path, join(project.path, "package"));
  await writeFile(join(path, "dirty.txt"), "dirty");
  assert.equal((await get()).dirty, true);
  await git("branch", "feature");
  const branches = (
    await app.inject(`/api/projects/${project.id}/branches`)
  ).json<ProjectBranches>();
  assert.deepEqual(branches, {
    current: "main",
    local: ["feature", "main"],
    remote: [],
  });
  await git("checkout", "--detach");
  assert.equal((await get()).branch, null);
  await rename(join(path, ".git"), join(path, ".former-git"));
  assert.equal(
    (await app.inject(`/api/projects/${project.id}/git`)).json().error.code,
    "not_git",
  );
  assert.equal(
    (await app.projects.list()).find((row) => row.id === project.id)?.kind,
    "folder",
  );
});
