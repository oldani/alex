import { domainError } from "@alex/app/v1";
import { gitText, runGit } from "@alex/app/v1/node";

const HEADS = "refs/heads/";
const REMOTES = "refs/remotes/";

/** Whether ref `ref` exists. */
const exists = async (cwd: string, ref: string) =>
  (await gitText(cwd, ["show-ref", "--verify", "--quiet", ref])) !== null;

/**
 * Checks out git branch `name` at `cwd`: a local branch, or a remote one (`origin/feature`) through its local
 * namesake, made to track it when there is none. Changes that don't conflict carry over; git refuses the rest.
 */
export async function switchBranch(cwd: string, name: string) {
  let args: string[];
  if (await exists(cwd, `${HEADS}${name}`)) args = ["switch", name];
  else if (await exists(cwd, `${REMOTES}${name}`)) {
    const short = await gitText(cwd, [
      "for-each-ref",
      "--format=%(refname:lstrip=3)",
      `${REMOTES}${name}`,
    ]);
    const local = short?.trim();
    args =
      local && (await exists(cwd, `${HEADS}${local}`))
        ? ["switch", local]
        : ["switch", "--track", name];
  } else
    throw domainError("branch_not_found", `Git branch "${name}" not found`);
  // Only existing refs reach here, and git branch names can't start with "-".
  const result = await runGit(args, { cwd, timeoutMs: 120_000 });
  if (!result.code) return;
  const stderr = result.stderr.trim();
  if (stderr.includes("index.lock"))
    throw domainError(
      "git_busy",
      "Another Git process is running in this folder. Try again.",
    );
  if (/would be overwritten|overwritten by checkout/.test(stderr))
    throw domainError(
      "checkout_failed",
      "Your changes conflict with that git branch. Commit or discard them first.",
    );
  if (/already (used by|checked out at)/.test(stderr))
    throw domainError(
      "checkout_failed",
      `Git branch "${name}" is checked out in another worktree.`,
    );
  throw domainError(
    "checkout_failed",
    stderr.slice(-4000) || "git switch failed",
  );
}
