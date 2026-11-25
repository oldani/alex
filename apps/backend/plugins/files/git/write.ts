import { domainError, invalid } from "@alex/app/v1";
import { join, rm, runGit, stat } from "@alex/app/v1/node";
import type { WorkingChange } from "../contract.ts";
import { locate, workingChanges } from "./read.ts";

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
    if (result.stderr.includes("index.lock"))
      throw domainError(
        "git_busy",
        "Another Git process is running in this folder. Try again.",
      );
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

/** `unstaged`: back to the index. `all`: back to HEAD. */
export type DiscardScope = "unstaged" | "all";
/**
 * Throws away each path's changes in `scope`. Untracked files are deleted from disk. Conflicted paths and untracked
 * folders (nested repositories) refuse the whole call before anything changes.
 */
export async function discard(
  cwd: string,
  paths: readonly string[],
  scope: DiscardScope,
) {
  const location = await locate(cwd);
  if (!location) throw invalid("args", "Not a git repository");
  const { changes } = await workingChanges(cwd, location);
  const byPath = new Map<string, WorkingChange>(
    changes.map((c) => [c.path, c]),
  );
  const deleteFromDisk: string[] = [];
  const unindex: string[] = [];
  const toIndex: string[] = [];
  const toHead: string[] = [];
  for (const path of new Set(paths)) {
    const change = byPath.get(path);
    if (!change) continue;
    if (change.status === "conflicted")
      throw invalid("args", `Resolve conflicts before discarding: ${path}`);
    if (change.status === "untracked") {
      if ((await stat(join(cwd, path)).catch(() => null))?.isDirectory())
        throw invalid("args", `Can't discard a folder: ${path}`);
      deleteFromDisk.push(path);
    } else if (change.staged === "added") {
      // The index keeps a new file unless the whole change goes.
      if (scope === "all") {
        unindex.push(path);
        deleteFromDisk.push(path);
      }
    } else if (scope === "all") toHead.push(path);
    else if (change.unstaged !== null) toIndex.push(path);
  }
  if (toIndex.length) await gitWrite(cwd, ["restore", "--worktree"], toIndex);
  if (toHead.length)
    await gitWrite(
      cwd,
      ["restore", "--source=HEAD", "--staged", "--worktree"],
      toHead,
    );
  if (unindex.length)
    await gitWriteEach(cwd, ["rm", "--cached", "--quiet"], unindex);
  for (const path of deleteFromDisk) await rm(join(cwd, path), { force: true });
}
