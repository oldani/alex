import { domainError } from "@alex/app/v1";
import { runGit } from "@alex/app/v1/node";
import type {
  Change,
  CommitDetail,
  CommitSummary,
  Repo,
  Side,
} from "./contract.ts";
import { MAX_FILE_BYTES, textSide } from "./paths.ts";

/** Read-only git on the conversation folder. `GIT_OPTIONAL_LOCKS=0` (set by `runGit`) keeps `status` off the index. */
const MAX_CHANGES = 1000;
const git = (cwd: string, args: readonly string[]) => runGit(args, { cwd });
async function checked(cwd: string, args: readonly string[]) {
  const result = await git(cwd, args);
  if (result.code) throw new Error(result.stderr.trim() || "git failed");
  return result.stdout.toString();
}
/** Records of `-z` output, without the empty one after the last separator. */
const records = (output: string) => output.split("\0").filter(Boolean);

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

/** A porcelain v2 status code: the work tree's letter wins over the index's. */
function statusOf(xy: string): Change["status"] {
  if (xy[1] === "D") return "deleted";
  if (xy[0] === "A") return "added";
  if (xy[0] === "D") return "deleted";
  return "modified";
}
/** Uncommitted changes in the folder against HEAD, with paths relative to it. */
export async function status(
  cwd: string,
  { prefix }: Location,
): Promise<{ repo: Repo; changes: Change[]; truncated: boolean }> {
  const output = await checked(cwd, [
    "status",
    "--porcelain=v2",
    "-z",
    "--branch",
    "--untracked-files=all",
    "--no-renames",
    "--ignore-submodules=dirty",
    "--",
    ".",
  ]);
  let branch: string | null = null,
    head: string | null = null;
  const changes: Change[] = [];
  // Porcelain paths are relative to the work tree's root, after a fixed number of fields.
  const add = (record: string, fields: number, status: Change["status"]) => {
    // A nested repository shows as its folder, with a trailing slash.
    const path = record.split(" ").slice(fields).join(" ").replace(/\/$/, "");
    changes.push({ path: path.slice(prefix.length), status });
  };
  for (const record of records(output)) {
    if (record.startsWith("# branch.head "))
      branch = record === "# branch.head (detached)" ? null : record.slice(14);
    else if (record.startsWith("# branch.oid "))
      head = record === "# branch.oid (initial)" ? null : record.slice(13);
    else if (record.startsWith("1 ")) add(record, 8, statusOf(record.slice(2)));
    else if (record.startsWith("u ")) add(record, 10, "conflicted");
    else if (record.startsWith("? ")) add(record, 1, "untracked");
  }
  changes.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return {
    repo: { branch, head },
    changes: changes.slice(0, MAX_CHANGES),
    truncated: changes.length > MAX_CHANGES,
  };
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
  const all = records(result.stdout.toString()).map((record) => {
    const [hash = "", short = "", author = "", time = "0", subject = ""] =
      record.split("\x1f");
    return { hash, short, author, time: Number(time) * 1000, subject };
  });
  return { commits: all.slice(0, limit), more: all.length > limit };
}

/** The full hash of a commit and of its first parent (`null` for a root commit). */
export async function resolveCommit(cwd: string, hash: string) {
  const resolved = await git(cwd, [
    "rev-parse",
    "--verify",
    "-q",
    `${hash}^{commit}`,
  ]);
  if (resolved.code) throw domainError("commit_not_found", "Commit not found");
  const full = resolved.stdout.toString().trim();
  const parent = await git(cwd, ["rev-parse", "--verify", "-q", `${full}^`]);
  return {
    hash: full,
    parent: parent.code ? null : parent.stdout.toString().trim(),
  };
}

const STATUS: Record<string, Change["status"]> = {
  A: "added",
  D: "deleted",
};
export async function commit(cwd: string, hash: string): Promise<CommitDetail> {
  const { hash: full, parent } = await resolveCommit(cwd, hash);
  const meta = await checked(cwd, [
    "show",
    "-s",
    "--format=%an%x1f%ct%x1f%B",
    full,
    "--",
  ]);
  const [author = "", time = "0", ...message] = meta.split("\x1f");
  // `--relative`: paths below the folder, relative to it, as everywhere else.
  const names = records(
    await checked(cwd, [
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
  const object = `${rev}:./${path}`;
  const size = await git(cwd, ["cat-file", "-s", object]);
  if (size.code) return { kind: "missing" };
  const bytes = Number(size.stdout.toString().trim());
  if (bytes > MAX_FILE_BYTES) return { kind: "tooLarge", size: bytes };
  const blob = await git(cwd, ["cat-file", "blob", object]);
  if (blob.code) throw new Error(blob.stderr.trim());
  return textSide(blob.stdout);
}
