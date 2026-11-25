import { domainError, PluginError } from "@alex/app/v1";
import { gitRoot, gitStatus, gitText, realpath } from "@alex/app/v1/node";
import type { GitStatus, ProjectBranches } from "./contract.ts";

const HEADS = "refs/heads/";
const REMOTES = "refs/remotes/";
const TIMEOUT_MS = 5_000;

/** Git isn't installed: the project is a plain folder. */
const missing = (error: unknown) =>
  (error as NodeJS.ErrnoException | undefined)?.code === "ENOENT";
/** Runs `read`, mapping launch failures: a missing Git is `absent()`, anything else `git_unavailable`. */
async function launch<T>(read: () => Promise<T>, absent: () => T) {
  try {
    return await read();
  } catch (error) {
    if (error instanceof PluginError) throw error;
    if (missing(error)) return absent();
    throw domainError("git_unavailable", "Unable to read git information");
  }
}
const notGit = () => {
  throw domainError("not_git", "Not a git project");
};

/** The project's work tree root, or `null` for a plain folder. */
export async function detect(cwd: string) {
  const root = await launch(
    () => gitRoot(cwd),
    () => null,
  );
  return root === null ? null : realpath(root);
}

export async function status(cwd: string): Promise<GitStatus> {
  const found = await launch(
    () => gitStatus(cwd, { untracked: "normal", timeoutMs: TIMEOUT_MS }),
    notGit,
  );
  return {
    branch: found.branch,
    head: found.head?.slice(0, 7) ?? "",
    dirty: found.entries.length > 0,
    ...(found.ahead === null ? {} : { ahead: found.ahead }),
    ...(found.behind === null ? {} : { behind: found.behind }),
  };
}

export async function branches(cwd: string): Promise<ProjectBranches> {
  const output = await launch(
    () =>
      gitText(cwd, ["for-each-ref", "--format=%(refname)", HEADS, REMOTES], {
        timeoutMs: TIMEOUT_MS,
      }),
    notGit,
  );
  if (output === null) notGit();
  const refs = (output ?? "").split("\n").filter(Boolean);
  const current = await launch(
    () =>
      gitText(cwd, ["symbolic-ref", "--quiet", "--short", "HEAD"], {
        timeoutMs: TIMEOUT_MS,
      }),
    () => null,
  );
  return {
    current: current?.trimEnd() ?? null,
    local: refs
      .filter((ref) => ref.startsWith(HEADS))
      .map((ref) => ref.slice(HEADS.length)),
    remote: refs
      .filter((ref) => ref.startsWith(REMOTES) && !ref.endsWith("/HEAD"))
      .map((ref) => ref.slice(REMOTES.length)),
  };
}
