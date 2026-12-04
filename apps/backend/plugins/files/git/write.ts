import { rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { domainError, invalid } from "@alex/app/v1";
import { nulRecords, runGit } from "@alex/app/v1/node";
import type { WorkingChange } from "../contract.ts";
import { locate, workingChanges } from "./read.ts";

/** Another Git process holds the index. */
function busy(): never {
  throw domainError(
    "git_busy",
    "Another Git process is running in this folder. Try again.",
  );
}
/**
 * Runs a Git write in the folder, with literal pathspecs. `paths` go through stdin
 * (`--pathspec-from-file=- --pathspec-file-nul`), so no path is read as an option or a glob. Another Git process
 * holding `index.lock` is `git_busy`: the owner can try again.
 */
export async function gitWrite(
  cwd: string,
  args: readonly string[],
  paths?: readonly string[],
): Promise<string> {
  const result = await runGit(
    [
      "--literal-pathspecs",
      ...args,
      ...(paths ? ["--pathspec-from-file=-", "--pathspec-file-nul"] : []),
    ],
    { cwd, ...(paths ? { input: paths.join("\0") } : {}) },
  );
  if (result.code) {
    if (result.stderr.includes("index.lock")) busy();
    throw new Error(result.stderr.trim() || "git failed");
  }
  return result.stdout.toString();
}

/** For commands without `--pathspec-from-file` (`git rm`): paths after `--`, 200 at a time. */
export async function gitWriteEach(
  cwd: string,
  args: readonly string[],
  paths: readonly string[],
) {
  for (let i = 0; i < paths.length; i += 200)
    await gitWrite(cwd, [...args, "--", ...paths.slice(i, i + 200)]);
}

/** Stages each path's changes, deletions included. Staging a conflicted path marks it resolved. */
export async function stage(cwd: string, paths: readonly string[]) {
  await gitWrite(cwd, ["add", "-A"], paths);
}

/** Puts each path's index entry back to HEAD's; before the first commit, takes it out of the index. */
export async function unstage(
  cwd: string,
  paths: readonly string[],
  hasHead: boolean,
) {
  if (hasHead) await gitWrite(cwd, ["restore", "--staged"], paths);
  else
    await gitWriteEach(
      cwd,
      ["rm", "--cached", "-r", "--quiet", "--ignore-unmatch"],
      paths,
    );
}

/**
 * Puts each path's unstaged changes back to the index; staged changes stay. Untracked files are deleted from disk.
 * Conflicted paths and untracked folders (nested repositories) refuse the whole call before anything changes.
 */
export async function discard(cwd: string, paths: readonly string[]) {
  const location = await locate(cwd);
  if (!location) throw invalid("args", "Not a git repository");
  const { changes } = await workingChanges(cwd, location);
  const byPath = new Map<string, WorkingChange>(
    changes.map((c) => [c.path, c]),
  );
  const deleteFromDisk: string[] = [];
  const toIndex: string[] = [];
  for (const path of new Set(paths)) {
    const change = byPath.get(path);
    if (!change) continue;
    if (change.status === "conflicted")
      throw invalid("args", `Resolve conflicts before discarding: ${path}`);
    if (change.status === "untracked") {
      if ((await stat(join(cwd, path)).catch(() => null))?.isDirectory())
        throw invalid("args", `Can't discard a folder: ${path}`);
      deleteFromDisk.push(path);
    } else if (change.unstaged !== null) toIndex.push(path);
  }
  if (toIndex.length) await gitWrite(cwd, ["restore", "--worktree"], toIndex);
  for (const path of deleteFromDisk) await rm(join(cwd, path), { force: true });
}

/**
 * Staged paths that aren't in the folder (`prefix` from the work tree's root). Renames are off, so a rename into the
 * folder shows its outside deletion, and `diff.relative` is off, so the list covers the whole index.
 */
async function stagedOutside(cwd: string, prefix: string) {
  const staged = nulRecords(
    await gitWrite(cwd, [
      "-c",
      "diff.relative=false",
      "diff",
      "--cached",
      "--name-only",
      "-z",
      "--no-renames",
    ]),
  );
  return staged.filter((path) => !path.startsWith(prefix));
}
const outsideRefusal = () =>
  domainError(
    "commit_failed",
    "Files outside this conversation's folder are staged. Commit them from a terminal.",
  );
const IDENTITY =
  /Please tell me who you are|Author identity unknown|empty ident/;
/** Commits what is staged (with `all`, every change in the folder first) and returns the new commit's ID. */
export async function createCommit(cwd: string, message: string, all: boolean) {
  const location = await locate(cwd);
  if (!location) throw invalid("args", "Not a git repository");
  // Refused before anything is staged; checked again after staging. Another process could still stage outside the
  // folder in the moment before `git commit` runs: nothing locks the index for longer than one Git command.
  if ((await stagedOutside(cwd, location.prefix)).length)
    throw outsideRefusal();
  if (all) {
    // Commit all was chosen while nothing was staged: staging since then would be committed unseen.
    const before = await runGit(["diff", "--cached", "--quiet"], { cwd });
    if (before.code !== 0)
      throw domainError(
        "commit_failed",
        "Changes were staged since. Review them, then commit.",
      );
    await gitWrite(cwd, ["add", "-A", "--", "."]);
    if ((await stagedOutside(cwd, location.prefix)).length)
      throw outsideRefusal();
  }
  const staged = await runGit(["diff", "--cached", "--quiet"], { cwd });
  if (staged.code === 0)
    throw domainError("nothing_to_commit", "Stage changes to commit");
  // Hooks can be slow.
  const result = await runGit(["commit", "-F", "-", "--cleanup=strip"], {
    cwd,
    input: message,
    timeoutMs: 120_000,
  });
  if (result.code) {
    if (result.stderr.includes("index.lock")) busy();
    if (IDENTITY.test(result.stderr))
      throw domainError(
        "git_identity_missing",
        "Set your Git name and email to commit",
      );
    throw domainError(
      "commit_failed",
      result.stderr.trim().slice(-4000) || "git commit failed",
    );
  }
  return { hash: (await gitWrite(cwd, ["rev-parse", "HEAD"])).trim() };
}
