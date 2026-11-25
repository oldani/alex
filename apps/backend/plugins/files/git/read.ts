import { domainError } from "@alex/app/v1";
import {
  commitId,
  gitChecked,
  gitStatus,
  nulRecords,
  runGit,
  type StatusPart,
} from "@alex/app/v1/node";
import type {
  Change,
  CommitDetail,
  CommitSummary,
  Repo,
  Side,
  WorkingChange,
} from "../contract.ts";
import { MAX_FILE_BYTES, textSide } from "../paths.ts";

/** Read-only git on the conversation folder. `GIT_OPTIONAL_LOCKS=0` (set by `runGit`) keeps `status` off the index. */
const MAX_CHANGES = 1000;
const git = (cwd: string, args: readonly string[]) => runGit(args, { cwd });

/** The folder's git directory and its path below the work tree's root, or `null` outside a repository. */
export async function locate(cwd: string) {
  const result = await git(cwd, [
    "rev-parse",
    "--path-format=absolute",
    "--git-dir",
    "--show-prefix",
  ]);
  if (result.code) return null;
  const [gitDir = "", prefix = ""] = result.stdout.toString().split("\n");
  return { gitDir, prefix };
}
export type Location = NonNullable<Awaited<ReturnType<typeof locate>>>;

/** One status for a change: the work tree's part wins over the index's. */
function statusOf(
  index: StatusPart | null,
  worktree: StatusPart | null,
): Change["status"] {
  if (worktree === "deleted") return "deleted";
  if (index === "added") return "added";
  if (index === "deleted") return "deleted";
  return "modified";
}
/** Uncommitted changes in the folder against HEAD, with paths relative to it, at most `MAX_CHANGES`. */
export async function status(
  cwd: string,
  location: Location,
): Promise<{
  repo: Repo;
  changes: WorkingChange[];
  truncated: boolean;
  staged: number;
}> {
  const { repo, changes } = await workingChanges(cwd, location);
  return {
    repo,
    changes: changes.slice(0, MAX_CHANGES),
    truncated: changes.length > MAX_CHANGES,
    staged: changes.filter((c) => c.staged !== null).length,
  };
}
/** Every uncommitted change in the folder, with paths relative to it. */
export async function workingChanges(
  cwd: string,
  { prefix }: Location,
): Promise<{ repo: NonNullable<Repo>; changes: WorkingChange[] }> {
  const found = await gitStatus(cwd, { folder: true, renames: false });
  const changes: WorkingChange[] = [];
  for (const entry of found.entries) {
    // Porcelain paths are relative to the work tree's root.
    const path = entry.path.slice(prefix.length);
    switch (entry.kind) {
      case "tracked":
        changes.push({
          path,
          status: statusOf(entry.index, entry.worktree),
          staged: entry.index,
          unstaged: entry.worktree,
        });
        break;
      case "renamed":
        throw new Error("git reported a rename despite --no-renames");
      case "conflicted":
        changes.push({
          path,
          status: "conflicted",
          staged: null,
          unstaged: null,
        });
        break;
      case "untracked":
        changes.push({
          path,
          status: "untracked",
          staged: null,
          unstaged: "untracked",
        });
        break;
    }
  }
  return { repo: { branch: found.branch, head: found.head }, changes };
}

export async function log(
  cwd: string,
  skip: number,
  limit: number,
): Promise<{ commits: CommitSummary[]; more: boolean }> {
  const result = await git(cwd, [
    "log",
    "-z",
    "--format=%H%x1f%h%x1f%an%x1f%ct%x1f%s",
    `--skip=${skip}`,
    "-n",
    String(limit + 1),
    "HEAD",
    "--",
    ".",
  ]);
  // No HEAD yet: no commits.
  if (result.code) return { commits: [], more: false };
  const all = nulRecords(result.stdout.toString()).map((record) => {
    const [hash = "", short = "", author = "", time = "0", subject = ""] =
      record.split("\x1f");
    return { hash, short, author, time: Number(time) * 1000, subject };
  });
  return { commits: all.slice(0, limit), more: all.length > limit };
}

/** The full hash of a commit and of its first parent (`null` for a root commit). */
export async function resolveCommit(cwd: string, hash: string) {
  const full = await commitId(cwd, hash);
  if (!full) throw domainError("commit_not_found", "Commit not found");
  return { hash: full, parent: await commitId(cwd, `${full}^`) };
}

const STATUS: Record<string, Change["status"]> = {
  A: "added",
  D: "deleted",
};
export async function commit(cwd: string, hash: string): Promise<CommitDetail> {
  const { hash: full, parent } = await resolveCommit(cwd, hash);
  const meta = await gitChecked(cwd, [
    "show",
    "-s",
    "--format=%an%x1f%ct%x1f%B",
    full,
    "--",
  ]);
  const [author = "", time = "0", ...message] = meta.split("\x1f");
  // `--relative`: paths below the folder, relative to it, as everywhere else.
  const names = nulRecords(
    await gitChecked(cwd, [
      "diff-tree",
      "-r",
      "-z",
      "--no-renames",
      "--name-status",
      "--relative",
      "--no-commit-id",
      ...(parent ? [parent, full] : ["--root", full]),
    ]),
  );
  const files: Change[] = [];
  for (let i = 0; i + 1 < names.length; i += 2)
    files.push({
      path: names[i + 1] as string,
      status: STATUS[names[i] as string] ?? "modified",
    });
  return {
    hash: full,
    author,
    time: Number(time) * 1000,
    message: message.join("\x1f").trim(),
    files: files.slice(0, MAX_CHANGES),
    truncated: files.length > MAX_CHANGES,
  };
}

/** A file as stored in `rev`, with `path` relative to the folder; missing when either is. */
export async function blobSide(
  cwd: string,
  rev: string | null,
  path: string,
): Promise<Side> {
  if (!rev) return { kind: "missing" };
  return objectSide(cwd, `${rev}:./${path}`);
}
/** A file as staged in the index, with `path` relative to the folder; missing when it isn't there. */
export const indexSide = (cwd: string, path: string) =>
  objectSide(cwd, `:./${path}`);
async function objectSide(cwd: string, object: string): Promise<Side> {
  const size = await git(cwd, ["cat-file", "-s", object]);
  if (size.code) return { kind: "missing" };
  const bytes = Number(size.stdout.toString().trim());
  if (bytes > MAX_FILE_BYTES) return { kind: "tooLarge", size: bytes };
  const blob = await git(cwd, ["cat-file", "blob", object]);
  if (blob.code) throw new Error(blob.stderr.trim());
  return textSide(blob.stdout);
}
