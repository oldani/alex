import { realpath } from "node:fs/promises";
import { domainError, PluginError } from "@alex/app/v1";
import { gitRoot, gitText } from "@alex/app/v1/node";
import type { ProjectBranches } from "@alex/app/v1";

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

export async function branches(cwd: string): Promise<ProjectBranches> {
  // `%(worktreepath)` names the checkout a local git branch is on.
  const output = await launch(
    () =>
      gitText(
        cwd,
        [
          "for-each-ref",
          "--format=%(refname)%00%(worktreepath)",
          HEADS,
          REMOTES,
        ],
        { timeoutMs: TIMEOUT_MS },
      ),
    notGit,
  );
  if (output === null) notGit();
  const refs = (output ?? "")
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [ref = "", worktree = ""] = line.split("\0");
      return { ref, worktree };
    });
  const found = await launch(
    () =>
      gitText(cwd, ["symbolic-ref", "--quiet", "--short", "HEAD"], {
        timeoutMs: TIMEOUT_MS,
      }),
    () => null,
  );
  const current = found?.trimEnd() || null;
  const local = refs.filter(({ ref }) => ref.startsWith(HEADS));
  return {
    current,
    local: local.map(({ ref }) => ref.slice(HEADS.length)),
    remote: refs
      .filter(({ ref }) => ref.startsWith(REMOTES) && !ref.endsWith("/HEAD"))
      .map(({ ref }) => ref.slice(REMOTES.length)),
    // A checkout has one HEAD: every other checked-out git branch is in another worktree.
    elsewhere: local
      .filter(
        ({ ref, worktree }) => worktree && ref.slice(HEADS.length) !== current,
      )
      .map(({ ref }) => ref.slice(HEADS.length)),
  };
}
