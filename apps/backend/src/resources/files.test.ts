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
import { NodeExecutionEnv } from "../agent/execution-env.js";
import { createFileSearch, rankFiles } from "./files.js";

const file = (path: string) => ({ path, kind: "file" as const });
const dir = (path: string) => ({ path, kind: "directory" as const });

describe("rankFiles", () => {
  it("ranks basename matches, then path segments, then shorter paths", () => {
    const entries = [
      file("docs/composer-notes.md"),
      file("src/components/composer.tsx"),
      file("composer/index.ts"),
      dir("composer"),
      file("src/a/composer.tsx"),
      file("src/decompose.ts"),
      file("README.md"),
    ];
    assert.deepEqual(
      rankFiles(entries, "composer").map((entry) => entry.path),
      [
        "composer",
        "src/a/composer.tsx",
        "src/components/composer.tsx",
        "docs/composer-notes.md",
        "composer/index.ts",
      ],
    );
  });
  it("matches case-insensitively and by subsequence", () => {
    assert.deepEqual(
      rankFiles(
        [file("src/ConversationView.tsx"), file("x.ts")],
        "convview",
      ).map((entry) => entry.path),
      ["src/ConversationView.tsx"],
    );
  });
  it("lists everything, shallow first, for an empty query", () => {
    assert.deepEqual(
      rankFiles([file("a/b/c.ts"), file("z.ts"), dir("a")], "").map(
        (entry) => entry.path,
      ),
      ["a", "z.ts", "a/b/c.ts"],
    );
  });
  it("ranks 50k paths quickly", () => {
    const entries = Array.from({ length: 50_000 }, (_, i) =>
      file(`packages/pkg-${i % 500}/src/module-${i}/file-${i}.ts`),
    );
    const started = performance.now();
    const result = rankFiles(entries, "file-4999");
    assert.equal(result[0]?.path.endsWith("/file-4999.ts"), true);
    assert.ok(performance.now() - started < 200);
  });
});

describe("createFileSearch", () => {
  function setup(t: { after: (fn: () => void) => void }) {
    const root = realpathSync(mkdtempSync(join(tmpdir(), "alex-files-")));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const cwd = join(root, "repo");
    mkdirSync(join(cwd, "src", "my dir"), { recursive: true });
    mkdirSync(join(cwd, "node_modules", "dep"), { recursive: true });
    mkdirSync(join(cwd, "dist"));
    writeFileSync(join(cwd, "src", "app.ts"), "");
    writeFileSync(join(cwd, "src", "my dir", "notes.md"), "");
    writeFileSync(join(cwd, "node_modules", "dep", "app.ts"), "");
    writeFileSync(join(cwd, "dist", "app.js"), "");
    writeFileSync(join(cwd, ".gitignore"), "dist/\n");
    mkdirSync(join(root, "sibling"));
    writeFileSync(join(root, "sibling", "shared.ts"), "");
    // NodeExecutionEnv has no listFiles: this exercises the fallback walk.
    const search = createFileSearch({
      createEnv: (path) => new NodeExecutionEnv({ cwd: path }),
      home: root,
    });
    return { root, cwd, search };
  }

  it("searches below the cwd, skipping node_modules and ignored files", async (t) => {
    const { cwd, search } = setup(t);
    assert.deepEqual(await search.search(cwd, "app"), {
      items: [file("src/app.ts")],
      truncated: false,
    });
    assert.deepEqual((await search.search(cwd, "my")).items, [
      dir("src/my dir/"),
      file("src/my dir/notes.md"),
    ]);
  });

  it("scopes queries with a folder like pi's editor, also outside the cwd", async (t) => {
    const { cwd, search } = setup(t);
    assert.deepEqual((await search.search(cwd, "src/")).items, [
      dir("src/my dir/"),
      file("src/app.ts"),
      file("src/my dir/notes.md"),
    ]);
    assert.deepEqual((await search.search(cwd, "src/my dir/no")).items, [
      file("src/my dir/notes.md"),
    ]);
    assert.deepEqual((await search.search(cwd, "../sibling/")).items, [
      file("../sibling/shared.ts"),
    ]);
    assert.deepEqual((await search.search(cwd, "~/sibling/sh")).items, [
      file("~/sibling/shared.ts"),
    ]);
  });

  it("limits results and reports truncation", async (t) => {
    const { cwd, search } = setup(t);
    const result = await search.search(cwd, "", 2);
    assert.equal(result.items.length, 2);
    assert.equal(result.truncated, true);
  });
});
