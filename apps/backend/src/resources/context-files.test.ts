/**
 * Mirrors the context file cases of pi's packages/coding-agent/test/resource-loader.test.ts (MIT License, Copyright
 * (c) 2025 Mario Zechner), plus Alex's realpath dedupe.
 */
import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { loadContextFiles, renderProjectContext } from "./context-files.js";

function setup(t: { after: (fn: () => void) => void }) {
  // realpath: macOS /var is a symlink to /private/var.
  const root = realpathSync(mkdtempSync(join(tmpdir(), "alex-context-")));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const globalDir = join(root, "alex-home");
  const cwd = join(root, "repo");
  mkdirSync(globalDir);
  mkdirSync(cwd);
  return { root, globalDir, cwd };
}
const contents = (files: { content: string }[]) =>
  files.map((file) => file.content);

describe("loadContextFiles", () => {
  it("loads the global file, then ancestors from the outermost to cwd", (t) => {
    const { root, globalDir, cwd } = setup(t);
    const nested = join(cwd, "packages", "app");
    mkdirSync(nested, { recursive: true });
    writeFileSync(join(globalDir, "AGENTS.md"), "global");
    writeFileSync(join(root, "CLAUDE.md"), "outer");
    writeFileSync(join(cwd, "AGENTS.md"), "repo");
    writeFileSync(join(nested, "AGENTS.md"), "app");
    const files = loadContextFiles({ globalDir, cwd: nested });
    assert.deepEqual(contents(files), ["global", "outer", "repo", "app"]);
    assert.deepEqual(
      files.map((file) => file.scope),
      ["global", "project", "project", "project"],
    );
    assert.equal(files[2]?.path, join(cwd, "AGENTS.md"));
  });

  it("prefers AGENTS.override.md within each directory while keeping ancestor layering", (t) => {
    const { globalDir, cwd } = setup(t);
    const nested = join(cwd, "service");
    mkdirSync(nested);
    writeFileSync(join(globalDir, "AGENTS.md"), "global instructions");
    writeFileSync(join(globalDir, "AGENTS.override.md"), "global override");
    writeFileSync(join(cwd, "AGENTS.md"), "project instructions");
    writeFileSync(join(cwd, "CLAUDE.md"), "claude instructions");
    writeFileSync(join(nested, "AGENTS.md"), "service instructions");
    writeFileSync(join(nested, "AGENTS.override.md"), "service override");
    assert.deepEqual(
      loadContextFiles({ globalDir, cwd: nested }).map(({ path, content }) => ({
        path,
        content,
      })),
      [
        {
          path: join(globalDir, "AGENTS.override.md"),
          content: "global override",
        },
        { path: join(cwd, "AGENTS.md"), content: "project instructions" },
        {
          path: join(nested, "AGENTS.override.md"),
          content: "service override",
        },
      ],
    );
  });

  it("ignores candidates that are directories", (t) => {
    const { globalDir, cwd } = setup(t);
    mkdirSync(join(cwd, "AGENTS.override.md"));
    mkdirSync(join(cwd, "AGENTS.md"));
    writeFileSync(join(cwd, "CLAUDE.md"), "claude");
    assert.deepEqual(contents(loadContextFiles({ globalDir, cwd })), [
      "claude",
    ]);
  });

  it("dedupes files reached through symlinks by realpath", (t) => {
    const { root, globalDir, cwd } = setup(t);
    const nested = join(cwd, "sub");
    mkdirSync(nested);
    writeFileSync(join(cwd, "AGENTS.md"), "shared");
    symlinkSync(join(cwd, "AGENTS.md"), join(nested, "AGENTS.md"));
    symlinkSync(join(cwd, "AGENTS.md"), join(globalDir, "AGENTS.md"));
    const files = loadContextFiles({ globalDir, cwd: nested });
    assert.deepEqual(
      files.map((file) => file.path),
      [join(globalDir, "AGENTS.md")],
    );
    // A cwd reached through a symlinked folder loads its file once too.
    symlinkSync(cwd, join(root, "alias"));
    rmSync(join(globalDir, "AGENTS.md"));
    assert.deepEqual(
      contents(
        loadContextFiles({ globalDir, cwd: join(root, "alias", "sub") }),
      ),
      ["shared"],
    );
  });

  it("loads only the global file for a scratch conversation", (t) => {
    const { globalDir, cwd } = setup(t);
    writeFileSync(join(globalDir, "AGENTS.md"), "global");
    writeFileSync(join(cwd, "AGENTS.md"), "project");
    assert.deepEqual(contents(loadContextFiles({ globalDir, cwd: null })), [
      "global",
    ]);
  });

  it("strips a byte order mark", (t) => {
    const { globalDir, cwd } = setup(t);
    writeFileSync(join(cwd, "AGENTS.md"), "\uFEFFrules");
    assert.deepEqual(contents(loadContextFiles({ globalDir, cwd })), ["rules"]);
  });
});

describe("loadContextFiles - nested worktree dedup", () => {
  // A linked-worktree skeleton without the git binary, as pi's tests build it.
  function nestedWorktree(t: { after: (fn: () => void) => void }) {
    const { root, globalDir } = setup(t);
    const main = join(root, "outer", "main");
    const worktree = join(main, "worktrees", "feat");
    const worktreeSrc = join(worktree, "src");
    mkdirSync(worktreeSrc, { recursive: true });
    const gitDir = join(main, ".git", "worktrees", "feat");
    mkdirSync(gitDir, { recursive: true });
    writeFileSync(join(main, ".git", "HEAD"), "ref: refs/heads/main\n");
    writeFileSync(join(gitDir, "HEAD"), "ref: refs/heads/feat\n");
    writeFileSync(join(gitDir, "commondir"), "../..");
    writeFileSync(join(worktree, ".git"), `gitdir: ${gitDir}\n`);
    return { root, globalDir, main, worktree, worktreeSrc };
  }

  it("skips the main repo's duplicate when the worktree root has its own", (t) => {
    const { globalDir, main, worktree, worktreeSrc } = nestedWorktree(t);
    writeFileSync(join(main, "AGENTS.md"), "main repo instructions");
    writeFileSync(join(worktree, "AGENTS.md"), "worktree instructions");
    assert.deepEqual(
      contents(loadContextFiles({ globalDir, cwd: worktreeSrc })),
      ["worktree instructions"],
    );
  });

  it("still inherits the main repo's context when the worktree root has none", (t) => {
    const { globalDir, main, worktreeSrc } = nestedWorktree(t);
    writeFileSync(join(main, "AGENTS.md"), "main repo instructions");
    assert.deepEqual(
      contents(loadContextFiles({ globalDir, cwd: worktreeSrc })),
      ["main repo instructions"],
    );
  });

  it("only skips the same file name", (t) => {
    const { globalDir, main, worktree, worktreeSrc } = nestedWorktree(t);
    writeFileSync(join(main, "CLAUDE.md"), "main repo instructions");
    writeFileSync(join(worktree, "AGENTS.md"), "worktree instructions");
    assert.deepEqual(
      contents(loadContextFiles({ globalDir, cwd: worktreeSrc })),
      ["main repo instructions", "worktree instructions"],
    );
  });

  it("keeps loading ancestors above the main repo", (t) => {
    const { root, globalDir, main, worktree, worktreeSrc } = nestedWorktree(t);
    writeFileSync(join(root, "outer", "AGENTS.md"), "outer instructions");
    writeFileSync(join(main, "AGENTS.md"), "main repo instructions");
    writeFileSync(join(worktree, "AGENTS.md"), "worktree instructions");
    assert.deepEqual(
      contents(loadContextFiles({ globalDir, cwd: worktreeSrc })),
      ["outer instructions", "worktree instructions"],
    );
  });
});

describe("renderProjectContext", () => {
  it("renders like pi", () => {
    assert.equal(
      renderProjectContext([
        { path: "/a/AGENTS.md", content: "one" },
        { path: "/b/CLAUDE.md", content: "two" },
      ]),
      'Project-specific instructions and guidelines:\n\n<project_instructions path="/a/AGENTS.md">\none\n</project_instructions>\n\n<project_instructions path="/b/CLAUDE.md">\ntwo\n</project_instructions>',
    );
  });
});
