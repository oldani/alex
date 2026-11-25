import { execFile } from "node:child_process";
import { domainError } from "../index.ts";

/** Binary-safe host git; nonzero exits are data, launch errors and timeouts reject. */
export function runGit(
  args: readonly string[],
  options: {
    cwd: string;
    env?: Record<string, string>;
    timeoutMs?: number;
    maxBytes?: number;
    input?: string;
  },
): Promise<{ code: number; stdout: Buffer; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      "git",
      [...args],
      {
        cwd: options.cwd,
        env: {
          ...process.env,
          ...options.env,
          GIT_TERMINAL_PROMPT: "0",
          GIT_OPTIONAL_LOCKS: "0",
          LC_ALL: "C",
        },
        encoding: "buffer",
        timeout: options.timeoutMs ?? 30_000,
        maxBuffer: options.maxBytes ?? 64 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        if (error && (typeof error.code !== "number" || error.killed)) {
          reject(error);
          return;
        }
        resolve({
          code: typeof error?.code === "number" ? error.code : 0,
          stdout,
          stderr: stderr.toString(),
        });
      },
    );
    child.stdin?.on("error", () => {});
    child.stdin?.end(options.input);
  });
}

type GitOptions = { input?: string; timeoutMs?: number };
const runOptions = (cwd: string, options: GitOptions = {}) => ({
  cwd,
  ...(options.input === undefined ? {} : { input: options.input }),
  ...(options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs }),
});

/** Git's stdout when it exits 0, otherwise null. Launch errors and timeouts reject, as in `runGit`. */
export async function gitText(
  cwd: string,
  args: readonly string[],
  options?: GitOptions,
): Promise<string | null> {
  const result = await runGit(args, runOptions(cwd, options));
  return result.code ? null : result.stdout.toString();
}

/** Git's stdout; a nonzero exit throws `fail(stderr)`, by default `new Error(stderr.trim() || "git failed")`. */
export async function gitChecked(
  cwd: string,
  args: readonly string[],
  options: GitOptions & { fail?: (stderr: string) => Error } = {},
): Promise<string> {
  const result = await runGit(args, runOptions(cwd, options));
  if (result.code)
    throw options.fail
      ? options.fail(result.stderr)
      : new Error(result.stderr.trim() || "git failed");
  return result.stdout.toString();
}

/** The records of `-z` output, without the empty one after the last separator. */
export const nulRecords = (output: string) =>
  output.split("\0").filter(Boolean);

/** The root of the work tree at `cwd` (`rev-parse --show-toplevel`), or null outside one. */
export async function gitRoot(cwd: string): Promise<string | null> {
  const root = await gitText(cwd, ["rev-parse", "--show-toplevel"]);
  return root === null ? null : root.trimEnd();
}

/** The full ID of the commit `ref` names (`rev-parse --verify -q --end-of-options <ref>^{commit}`), or null. */
export async function commitId(
  cwd: string,
  ref: string,
): Promise<string | null> {
  const id = await gitText(cwd, [
    "rev-parse",
    "--verify",
    "-q",
    "--end-of-options",
    `${ref}^{commit}`,
  ]);
  return id === null ? null : id.trim() || null;
}

export type StatusPart = "added" | "modified" | "deleted";
export type StatusEntry =
  /** `index`: HEAD → index. `worktree`: index → disk. `null`: no change in that part. */
  | {
      kind: "tracked";
      path: string;
      index: StatusPart | null;
      worktree: StatusPart | null;
    }
  /** A staged rename: `from` HEAD to `path` in the index. `worktree`: index → disk, as above. */
  | { kind: "renamed"; path: string; from: string; worktree: StatusPart | null }
  | { kind: "conflicted"; path: string }
  | { kind: "untracked"; path: string };
export type GitStatus = {
  /** `null` for a detached HEAD. */
  branch: string | null;
  /** The full ID, `null` before the first commit. */
  head: string | null;
  /** Commits ahead of and behind the upstream, `null` without one. */
  ahead: number | null;
  behind: number | null;
  /** Sorted by path. Paths are relative to the work tree's root, as Git prints them. */
  entries: StatusEntry[];
};

function part(letter: string | undefined): StatusPart | null {
  switch (letter) {
    case "A":
      return "added";
    case "D":
      return "deleted";
    case "M":
    case "T":
      return "modified";
    default:
      return null;
  }
}
/** The path after a record's fixed fields. A nested repository shows as its folder with a trailing slash. */
const pathAfter = (record: string, fields: number) =>
  record.split(" ").slice(fields).join(" ").replace(/\/$/, "");

/**
 * `git status --porcelain=v2 -z --branch --ignore-submodules=dirty`, with `--untracked-files=all` (default) or
 * `normal`. `folder: true` limits it to `cwd`'s folder (`-- .`). `renames: false` adds `--no-renames`: a staged
 * rename is then a deleted entry and an added one.
 */
export async function gitStatus(
  cwd: string,
  options: {
    folder?: boolean;
    untracked?: "all" | "normal";
    renames?: boolean;
    timeoutMs?: number;
  } = {},
): Promise<GitStatus> {
  const result = await runGit(
    [
      "status",
      "--porcelain=v2",
      "-z",
      "--branch",
      `--untracked-files=${options.untracked ?? "all"}`,
      ...(options.renames === false ? ["--no-renames"] : []),
      "--ignore-submodules=dirty",
      ...(options.folder ? ["--", "."] : []),
    ],
    runOptions(cwd, options),
  );
  if (result.code) {
    if (/not a git repository/i.test(result.stderr))
      throw domainError("not_git", "Not a git project");
    throw new Error(result.stderr.trim() || "git status failed");
  }
  const status: GitStatus = {
    branch: null,
    head: null,
    ahead: null,
    behind: null,
    entries: [],
  };
  // -z also separates the headers. A `2` record is followed by a separate record with the original path.
  const records = result.stdout.toString().split("\0");
  for (let i = 0; i < records.length; i++) {
    const record = records[i] ?? "";
    if (record.startsWith("# branch.head ")) {
      const branch = record.slice(14);
      status.branch = branch === "(detached)" ? null : branch;
    } else if (record.startsWith("# branch.oid ")) {
      const oid = record.slice(13);
      status.head = oid === "(initial)" ? null : oid;
    } else if (record.startsWith("# branch.ab ")) {
      const match = /^# branch.ab \+(\d+) -(\d+)$/.exec(record);
      if (match) {
        status.ahead = Number(match[1]);
        status.behind = Number(match[2]);
      }
    } else if (record.startsWith("1 "))
      status.entries.push({
        kind: "tracked",
        path: pathAfter(record, 8),
        index: part(record[2]),
        worktree: part(record[3]),
      });
    else if (record.startsWith("2 ")) {
      const path = pathAfter(record, 9);
      const from = records[++i] ?? "";
      // A copy (only with `status.renames=copies`) leaves its source unchanged.
      status.entries.push(
        record[2] === "R"
          ? { kind: "renamed", path, from, worktree: part(record[3]) }
          : {
              kind: "tracked",
              path,
              index: "added",
              worktree: part(record[3]),
            },
      );
    } else if (record.startsWith("u "))
      status.entries.push({ kind: "conflicted", path: pathAfter(record, 10) });
    else if (record.startsWith("? "))
      status.entries.push({ kind: "untracked", path: pathAfter(record, 1) });
  }
  status.entries.sort((a, b) =>
    a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
  );
  return status;
}
