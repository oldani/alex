import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { loadContextFiles } from "#plugins/resources/context-files.ts";
import { runGit } from "#src/app/v1/node/git-process.ts";
import { gitRepo } from "#support/git.ts";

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

test("context files layer global, then ancestors to cwd, preferring AGENTS.override.md; scratch gets global only", (t) => {
  const { root, globalDir, cwd } = setup(t);
  const nested = join(cwd, "service");
  mkdirSync(nested);
  writeFileSync(join(globalDir, "AGENTS.md"), "global");
  writeFileSync(join(root, "CLAUDE.md"), "outer");
  writeFileSync(join(cwd, "AGENTS.md"), "repo");
  writeFileSync(join(nested, "AGENTS.md"), "service");
  writeFileSync(join(nested, "AGENTS.override.md"), "service override");
  const files = loadContextFiles({ globalDir, cwd: nested });
  assert.deepEqual(contents(files), [
    "global",
    "outer",
    "repo",
    "service override",
  ]);
  assert.deepEqual(
    files.map((file) => file.scope),
    ["global", "project", "project", "project"],
  );
  assert.deepEqual(contents(loadContextFiles({ globalDir, cwd: null })), [
    "global",
  ]);
});

test("context files reached through symlinks load once", (t) => {
  const { root, globalDir, cwd } = setup(t);
  const nested = join(cwd, "sub");
  mkdirSync(nested);
  writeFileSync(join(cwd, "AGENTS.md"), "shared");
  symlinkSync(join(cwd, "AGENTS.md"), join(nested, "AGENTS.md"));
  symlinkSync(join(cwd, "AGENTS.md"), join(globalDir, "AGENTS.md"));
  assert.deepEqual(
    loadContextFiles({ globalDir, cwd: nested }).map((file) => file.path),
    [join(globalDir, "AGENTS.md")],
  );
  // A cwd reached through a symlinked folder loads its file once too.
  symlinkSync(cwd, join(root, "alias"));
  rmSync(join(globalDir, "AGENTS.md"));
  assert.deepEqual(
    contents(loadContextFiles({ globalDir, cwd: join(root, "alias", "sub") })),
    ["shared"],
  );
});

test("a worktree outside its repository loads the repository's ancestors, not its own", async (t) => {
  const { root, globalDir, cwd } = setup(t);
  const repo = await gitRepo();
  t.after(() => repo.close());
  writeFileSync(join(cwd, "CLAUDE.md"), "outer");
  // The repository lives in `cwd`; its worktree in another tree whose ancestors hold their own file.
  const main = join(cwd, "main");
  renameSync(repo.path, main);
  writeFileSync(join(main, "AGENTS.md"), "repo");
  const git = (...args: string[]) =>
    runGit(["-C", main, ...args], { cwd: main });
  await git("add", "AGENTS.md");
  await git("commit", "-qm", "agents");
  const holder = join(root, "worktrees");
  mkdirSync(holder);
  writeFileSync(join(holder, "AGENTS.md"), "unrelated");
  const worktree = join(holder, "main");
  await git("worktree", "add", "-q", "-b", "alex/x", worktree);
  assert.deepEqual(contents(loadContextFiles({ globalDir, cwd: worktree })), [
    "outer",
    "repo",
  ]);
  assert.equal(
    loadContextFiles({ globalDir, cwd: worktree })[1]?.path,
    join(worktree, "AGENTS.md"),
  );
});
