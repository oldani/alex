import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { NodeExecutionEnv } from "@alex/app/v1/node";
import { createFileSearch } from "#src/fs/file-search.ts";
import { createEnvironments } from "#src/harness/environments.ts";
import { ctx } from "#support/chord.ts";

const file = (path: string) => ({ path, kind: "file" as const });
const dir = (path: string) => ({ path, kind: "directory" as const });
const paths = (result: { items: { kind: string; path: string }[] }) =>
  result.items.map(({ kind, path }) => ({ kind, path }));

describe("createFileSearch", () => {
  function setup(t: { after: (fn: () => unknown) => void }) {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "alex-files-")));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const cwd = join(root, "repo");
    mkdirSync(join(cwd, "src", "my dir"), { recursive: true });
    mkdirSync(join(cwd, "node_modules", "dep"), { recursive: true });
    writeFileSync(join(cwd, "src", "app.ts"), "");
    writeFileSync(join(cwd, "src", "my dir", "notes.md"), "");
    writeFileSync(join(cwd, "node_modules", "dep", "app.ts"), "");
    mkdirSync(join(root, "sibling"));
    writeFileSync(join(root, "sibling", "shared.ts"), "");
    const environments = createEnvironments((message) => {
      throw new Error(message);
    });
    const search = createFileSearch({
      createEnv: environments.createEnv,
      home: root,
    });
    t.after(async () => {
      search.close();
      await environments.close();
    });
    return { root, cwd, search };
  }

  it("searches below the cwd in the daemon, reading node_modules only when named", async (t) => {
    const { cwd, search } = setup(t);
    const found = await search.search(cwd, "app", ctx);
    assert.deepEqual(found, {
      items: [{ ...file("src/app.ts"), marks: [4, 5, 6] }],
      truncated: false,
      complete: true,
    });
    assert.deepEqual(paths(await search.search(cwd, "my", ctx)), [
      dir("src/my dir/"),
    ]);
  });

  it("scopes queries with a folder like pi's editor, also outside the cwd", async (t) => {
    const { cwd, search } = setup(t);
    assert.deepEqual(paths(await search.search(cwd, "src/", ctx)), [
      dir("src/my dir/"),
      file("src/app.ts"),
    ]);
    // Typed differently, the same folder: shown as typed, its marks moved along.
    const typed = await search.search(cwd, "./src/my dir/no", ctx);
    assert.deepEqual(typed.items, [
      { ...file("./src/my dir/notes.md"), marks: [13, 14] },
    ]);
    assert.deepEqual(paths(await search.search(cwd, "../sibling/", ctx)), [
      file("../sibling/shared.ts"),
    ]);
    assert.deepEqual(paths(await search.search(cwd, "~/sibling/sh", ctx)), [
      file("~/sibling/shared.ts"),
    ]);
  });

  it("refuses without the pi-env daemon", async () => {
    const search = createFileSearch({
      createEnv: (path) => new NodeExecutionEnv({ cwd: path }),
    });
    await assert.rejects(search.search(tmpdir(), "a", ctx), {
      code: "file_search_unavailable",
    });
  });
});
