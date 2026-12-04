import { realpath, stat } from "node:fs/promises";
import { domainError, type ErrorCode } from "@alex/app/v1";
import {
  commitId,
  gitChecked,
  gitRoot,
  gitStatus,
  gitText,
} from "@alex/app/v1/node";

/** Runs git in `cwd`: its stdout, or `null` when it exits nonzero. */
const run = (cwd: string, args: string[], timeoutMs?: number) =>
  gitText(cwd, args, timeoutMs ? { timeoutMs } : {});
/** Runs git in `cwd`, throwing `code` with git's message when it fails. */
const must = (
  cwd: string,
  args: string[],
  code: ErrorCode,
  message: string,
  timeoutMs?: number,
) =>
  gitChecked(cwd, args, {
    ...(timeoutMs ? { timeoutMs } : {}),
    fail: (stderr) =>
      domainError(
        code,
        stderr.trim() ? `${message}: ${stderr.trim()}` : message,
      ),
  });

/** The root of the work tree at `cwd`, or `null` outside one. */
export const topLevel = gitRoot;
/**
 * What is at `path`: `absent` (nothing there), `worktree` (the root of a work tree git finished creating), or
 * `unknown` (something is there, but git couldn't say it is that work tree). Only `absent` proves git made nothing.
 */
export async function probe(path: string) {
  const exists = await stat(path).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return false;
      throw error;
    },
  );
  if (!exists) return "absent" as const;
  const root = await topLevel(path).catch(() => null);
  if (root === null) return "unknown" as const;
  return (await realpath(root).catch(() => root)) ===
    (await realpath(path).catch(() => path))
    ? ("worktree" as const)
    : ("unknown" as const);
}
export async function validBranch(repo: string, name: string) {
  await must(
    repo,
    ["check-ref-format", "--branch", name],
    "branch_invalid",
    `"${name}" is not a valid git branch name`,
  );
}
export async function branchExists(repo: string, name: string) {
  return (
    (await run(repo, [
      "show-ref",
      "--verify",
      "--quiet",
      `refs/heads/${name}`,
    ])) !== null
  );
}
/** The full SHA of the commit `ref` names. */
export async function resolve(repo: string, ref: string) {
  const id = await commitId(repo, ref);
  if (!id)
    throw domainError("branch_not_found", `Git branch "${ref}" not found`);
  return id;
}
/** The commit git branch `name` points at, or `null` without one. */
export async function branchCommit(repo: string, name: string) {
  const id = await run(repo, [
    "rev-parse",
    "--verify",
    "-q",
    `refs/heads/${name}`,
  ]);
  return id === null ? null : id.trim();
}
/** Checks out new git branch `branch` at `baseCommit` in `path`, without an upstream. */
export async function add(
  repo: string,
  path: string,
  branch: string,
  baseCommit: string,
) {
  await must(
    repo,
    ["worktree", "add", "--no-track", "-b", branch, path, baseCommit],
    "worktree_failed",
    "Couldn't create the worktree",
    300_000,
  );
}
/** Forgets worktrees whose folders are gone. */
export async function prune(repo: string) {
  await must(
    repo,
    ["worktree", "prune"],
    "worktree_failed",
    "git prune failed",
  );
}
/** Removes the checkout at `path`; `force` also discards changes and untracked files. */
export async function remove(repo: string, path: string, force: boolean) {
  await must(
    repo,
    ["worktree", "remove", ...(force ? ["--force"] : []), path],
    "worktree_failed",
    "Couldn't remove the worktree",
  );
}
/** Ignored files and folders in `path`, such as `.env` or `node_modules/`; an ignored folder counts once. */
export async function ignored(path: string) {
  const output = await must(
    path,
    [
      "ls-files",
      "--others",
      "--ignored",
      "--exclude-standard",
      "--directory",
      "-z",
    ],
    "worktree_failed",
    "Couldn't list the worktree's ignored files",
  );
  return output.split("\0").filter(Boolean).length;
}
/** The git branch checked out at `path`, or `null` for a detached HEAD. */
export async function head(path: string) {
  const branch = await run(path, ["symbolic-ref", "-q", "--short", "HEAD"]);
  if (branch !== null) return branch.trim();
  // `symbolic-ref -q` exits 1 for a detached HEAD; anything else is a git failure.
  await must(
    path,
    ["rev-parse", "--verify", "-q", "HEAD"],
    "worktree_failed",
    "Couldn't read the worktree's HEAD",
  );
  return null;
}
/** Changed paths in `path`, untracked files included; a staged rename counts once. */
export async function changes(path: string) {
  try {
    return (await gitStatus(path)).entries.length;
  } catch (error) {
    throw domainError(
      "worktree_failed",
      `Couldn't read the worktree's status: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}
/** Commits of git branch `branch` that no other branch or remote ref holds; 0 without the branch. */
export async function uniqueCommits(repo: string, branch: string) {
  if (!(await branchExists(repo, branch))) return 0;
  const output = await must(
    repo,
    [
      "rev-list",
      "--count",
      `refs/heads/${branch}`,
      "--not",
      `--exclude=${branch}`,
      "--branches",
      "--remotes",
    ],
    "worktree_failed",
    "Couldn't count the git branch's commits",
  );
  return Number(output.trim()) || 0;
}
export async function deleteBranch(repo: string, branch: string) {
  await must(
    repo,
    ["branch", "-D", branch],
    "worktree_failed",
    `Couldn't delete git branch "${branch}"`,
  );
}
