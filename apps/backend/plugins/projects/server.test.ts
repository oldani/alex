import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, writeFile, symlink } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { pluginFixture, clientOf, ctx } from "../../src/testing/chord.ts";
import { Projects } from "./contract.ts";
const exec = promisify(execFile);
test("projects plugin: canonical folders, concurrent duplicates, git/branches, file search and removal", async (t) => {
  const f = await pluginFixture("projects");
  t.after(() => f.cleanup());
  const a = await clientOf(f.host);
  t.after(() => a.client.close(ctx));
  const projects = await a.client.get(Projects, {}, ctx);
  const path = join(f.home, "repo");
  await mkdir(path);
  await writeFile(join(path, "hello.ts"), "hello");
  await exec("git", ["init", "-b", "main", path]);
  await exec("git", [
    "-C",
    path,
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.test",
    "add",
    "hello.ts",
  ]);
  await exec("git", [
    "-C",
    path,
    "-c",
    "user.name=Test",
    "-c",
    "user.email=test@example.test",
    "commit",
    "-m",
    "fixture",
  ]);
  const aliases = join(f.home, "alias");
  await symlink(path, aliases);
  const added = await projects.add({ path: aliases }, ctx);
  assert.equal(added.path, path);
  assert.equal(added.kind, "git");
  assert.equal(projects.projects.value.length, 1);
  await assert.rejects(projects.add({ path }, ctx), /Already added/);
  const renamed = await projects.rename({ id: added.id, name: "Renamed" }, ctx);
  assert.equal(renamed.name, "Renamed");
  assert.equal(projects.projects.value[0]?.name, "Renamed");
  const status = await projects.git({ id: added.id }, ctx);
  assert.equal(status.branch, "main");
  assert.equal(status.dirty, false);
  const branches = await projects.branches({ id: added.id }, ctx);
  assert.deepEqual(branches.local, ["main"]);
  await writeFile(join(path, "hello.ts"), "changed");
  assert.equal((await projects.git({ id: added.id }, ctx)).dirty, true);
  assert.equal(
    (await projects.files({ id: added.id, query: "hello" }, ctx)).items[0]
      ?.path,
    "hello.ts",
  );
  assert.ok(
    (await projects.directories({ path: f.home }, ctx)).entries.some(
      (e) => e.name === "repo",
    ),
  );
  await projects.touch({ id: added.id }, ctx);
  assert.ok(projects.projects.value[0]?.lastUsedAt);
  await projects.remove({ id: added.id }, ctx);
  assert.equal(projects.projects.value.length, 0);
  await assert.rejects(projects.git({ id: added.id }, ctx), /not found/i);
  await assert.rejects(projects.touch({ id: added.id }, ctx), /not found/i);
  const folder = join(f.home, "folder");
  await mkdir(folder);
  const results = await Promise.allSettled([
    projects.add({ path: folder }, ctx),
    projects.add({ path: folder }, ctx),
  ]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  const only = projects.projects.value[0];
  assert.ok(only);
  await assert.rejects(projects.git({ id: only.id }, ctx), /Not a git project/);
  assert.deepEqual(f.unserved(), []);
  assert.deepEqual(f.errors, []);
});
