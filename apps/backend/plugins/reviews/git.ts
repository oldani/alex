import { domainError, invalid } from "@alex/app/v1";
import { runGit } from "@alex/app/v1/node";
import type { ReviewTarget, TargetInput } from "./contract.ts";

/** Read-only git in the parent's folder; refs from the owner always follow `--end-of-options`. */
async function out(cwd: string, args: readonly string[], input?: string) {
  const result = await runGit(args, {
    cwd,
    ...(input === undefined ? {} : { input }),
  });
  return result.code ? null : result.stdout.toString().trim();
}
const nothing = (message: string) => domainError("nothing_to_review", message);

/** The commit `ref` names, as a full ID. */
async function commitOf(cwd: string, ref: string) {
  const sha = await out(cwd, [
    "rev-parse",
    "--verify",
    "--quiet",
    "--end-of-options",
    `${ref}^{commit}`,
  ]);
  if (!sha) throw domainError("commit_not_found", `No commit named ${ref}`);
  return sha;
}
/** Whether the work tree has staged, unstaged, or untracked changes. */
async function dirty(cwd: string) {
  return !!(await out(cwd, ["status", "--porcelain"]));
}

/** Resolves what the owner asked to review, pinning every commit; refuses an empty target. */
export async function resolveTarget(
  cwd: string,
  input: TargetInput,
): Promise<ReviewTarget> {
  if ((await out(cwd, ["rev-parse", "--show-toplevel"])) === null)
    throw domainError("not_git", "Not a git project");
  switch (input.kind) {
    case "uncommitted":
      if (!(await dirty(cwd))) throw nothing("No uncommitted changes");
      return { kind: "uncommitted" };
    case "commit": {
      const commit = await commitOf(cwd, input.ref);
      const subject = await out(cwd, ["log", "-1", "--format=%s", commit]);
      return { kind: "commit", commit, subject: subject ?? "" };
    }
    case "range": {
      const from = await commitOf(cwd, input.from);
      const to = await commitOf(cwd, input.to ?? "HEAD");
      const ancestor = await runGit(["merge-base", "--is-ancestor", from, to], {
        cwd,
      });
      if (ancestor.code)
        throw invalid(
          "args",
          `${input.from} isn't before ${input.to ?? "HEAD"}`,
        );
      // A root commit has no parent: its range starts from the empty tree.
      const base =
        (await out(cwd, ["rev-parse", "--verify", "--quiet", `${from}^`])) ??
        (await out(cwd, ["hash-object", "-t", "tree", "--stdin"], ""));
      if (!base) throw new Error("git couldn't name the empty tree");
      const count = Number(
        await out(cwd, ["rev-list", "--count", to, "--not", `${from}^@`]),
      );
      return { kind: "range", from, to, base, count };
    }
    case "branch": {
      const base = await commitOf(cwd, input.base);
      const mergeBase = await out(cwd, ["merge-base", "HEAD", base]);
      if (!mergeBase)
        throw invalid("args", `${input.base} shares no history with HEAD`);
      if (
        mergeBase === (await out(cwd, ["rev-parse", "HEAD"])) &&
        !(await dirty(cwd))
      )
        throw nothing(`Nothing new since ${input.base}`);
      return { kind: "branch", base: input.base, mergeBase };
    }
  }
}

/** Refuses a prepared target whose pinned commits are gone (a start long after its prepare). */
export async function checkTarget(cwd: string, target: ReviewTarget) {
  const commits =
    target.kind === "commit"
      ? [target.commit]
      : target.kind === "range"
        ? [target.from, target.to]
        : target.kind === "branch"
          ? [target.mergeBase]
          : [];
  for (const commit of commits)
    if ((await runGit(["cat-file", "-e", `${commit}^{commit}`], { cwd })).code)
      throw domainError("commit_not_found", `No commit ${commit.slice(0, 7)}`);
}
