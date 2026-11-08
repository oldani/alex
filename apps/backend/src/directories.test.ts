import assert from "node:assert/strict";
import test from "node:test";
import { chmod, mkdir, realpath, symlink, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { DirectoryListing } from "@alex/protocol";
import { testApp } from "./testing/test-app.js";

test("directory API defaults to home, follows directory links, and maps filesystem errors", async (t) => {
  const fixture = await testApp();
  t.after(async () => {
    await chmod(join(fixture.home, "locked"), 0o700);
    await fixture.cleanup();
  });
  const { app, home } = fixture;
  for (const path of ["Beta", "alpha", ".hidden", "locked"])
    await mkdir(join(home, path));
  await mkdir(join(home, "Beta", ".git"));
  await writeFile(join(home, "file"), "not a directory");
  await symlink(join(home, "alpha"), join(home, "link"));
  await chmod(join(home, "locked"), 0);
  for (const query of ["", "?path=~"]) {
    const response = await app.inject(`/api/fs/directories${query}`);
    assert.equal(response.statusCode, 200);
    const listing = response.json<DirectoryListing>();
    assert.equal(listing.path, await realpath(homedir()));
    assert.equal(listing.displayPath, "~");
  }
  const get = (path: string) =>
    app.inject(`/api/fs/directories?path=${encodeURIComponent(path)}`);
  const listing = (await get(home)).json<DirectoryListing>();
  assert.deepEqual(
    listing.entries.map((entry) => entry.name),
    [".hidden", "alpha", "Beta", "link", "locked", "scratch"],
  );
  assert.equal(listing.entries[0]?.hidden, true);
  assert.equal(
    listing.entries.find((entry) => entry.name === "Beta")?.isGitRoot,
    true,
  );
  assert.equal((await get(join(home, "file"))).statusCode, 404);
  assert.equal((await get(join(home, "absent"))).statusCode, 404);
  assert.equal((await get("relative")).statusCode, 400);
  const expanded = await get("~/.");
  assert.equal(
    expanded.json<DirectoryListing>().path,
    await realpath(homedir()),
  );
  const many = join(home, "many");
  await mkdir(many);
  await Promise.all(
    Array.from({ length: 2001 }, (_, i) => mkdir(join(many, String(i)))),
  );
  const capped = (await get(many)).json<DirectoryListing>();
  assert.equal(capped.entries.length, 2000);
  assert.equal(capped.truncated, true);
  // Sorted before the cap: the dropped name is the last one alphabetically.
  assert.equal(capped.entries.at(-1)?.name, "998");
  assert.ok(!capped.entries.some((entry) => entry.name === "999"));
  if (process.getuid?.() !== 0)
    assert.equal((await get(join(home, "locked"))).statusCode, 403);
});
