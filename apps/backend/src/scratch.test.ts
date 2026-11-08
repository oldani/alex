import assert from "node:assert/strict";
import test from "node:test";
import {
  mkdir,
  mkdtemp,
  realpath,
  rm,
  stat,
  symlink,
  utimes,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createScratchStore } from "./projects/scratch.js";
import { testApp, testMeta } from "./testing/test-app.js";
import { createConversation } from "./agent/testing.js";

test("boot sweep waits for durable cwd references before removing crash leftovers", async (t) => {
  const fixture = await testApp();
  t.after(() => fixture.cleanup());
  const kept = await fixture.app.scratch.createScratch();
  const orphan = await fixture.app.scratch.createScratch();
  await createConversation(fixture.app.agent, {
    cwd: kept.path,
    meta: { ...testMeta("Scratch"), scratch: true },
  });
  const old = new Date(Date.now() - 3_600_001);
  await utimes(kept.path, old, old);
  await utimes(orphan.path, old, old);
  await fixture.app.close();
  const reopened = await testApp({ home: fixture.home });
  try {
    assert.ok((await stat(kept.path)).isDirectory());
    await assert.rejects(stat(orphan.path), { code: "ENOENT" });
  } finally {
    await reopened.cleanup();
  }
});

test("scratch lifecycle is private, path-safe and sweeps only old unreferenced directories", async (t) => {
  const home = await realpath(await mkdtemp(join(tmpdir(), "alex-scratch-")));
  t.after(() => rm(home, { recursive: true, force: true }));
  const store = createScratchStore(home);
  const referenced = await store.createScratch();
  const orphan = await store.createScratch();
  const fresh = await store.createScratch();
  assert.equal((await stat(fresh.path)).mode & 0o777, 0o700);
  const old = new Date(Date.now() - 3_600_001);
  for (const path of [referenced.path, orphan.path])
    await utimes(path, old, old);
  const foreign = join(home, "scratch", "not-a-scratch-folder");
  await mkdir(foreign);
  await utimes(foreign, old, old);
  const outside = join(home, "outside");
  await mkdir(outside);
  const link = join(home, "scratch", "link");
  await symlink(outside, link);
  const insideLink = join(home, "scratch", "inside-link");
  await symlink(fresh.path, insideLink);
  for (const unsafe of [
    home,
    outside,
    link,
    insideLink,
    `${join(home, "scratch")}/../outside`,
    `${referenced.path}/child`,
    `${referenced.path}/`,
    foreign,
  ]) {
    await assert.rejects(store.removeScratch(unsafe), /Unsafe/);
  }
  await store.sweepScratch([referenced.path]);
  await assert.rejects(stat(orphan.path), { code: "ENOENT" });
  assert.ok((await stat(referenced.path)).isDirectory());
  assert.ok((await stat(fresh.path)).isDirectory());
  assert.ok((await stat(outside)).isDirectory());
  assert.ok((await stat(foreign)).isDirectory());
  await store.removeScratch(fresh.path);
  await assert.rejects(stat(fresh.path), { code: "ENOENT" });
});
