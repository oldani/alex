import type { TargetInput } from "@plugins/reviews/contract";

/** The base branch a branch review compares against: the worktree's base, else `main` or `master`. */
export function defaultBase(
  worktreeBase: string | undefined,
  local: readonly string[] | undefined,
) {
  if (worktreeBase) return worktreeBase;
  return ["main", "master"].find((name) => local?.includes(name));
}

/**
 * What a new review starts on, as in pi: uncommitted changes when there are any, else the branch against its base
 * when the conversation has a worktree or is on another branch, else the latest commit.
 */
export function defaultTarget(state: {
  changes: number;
  worktree: boolean;
  branch: string | null | undefined;
  base: string | undefined;
  latest: string | undefined;
}): TargetInput | undefined {
  if (state.changes > 0) return { kind: "uncommitted" };
  if (
    state.base &&
    (state.worktree || (state.branch && state.branch !== state.base))
  )
    return { kind: "branch", base: state.base };
  if (state.latest) return { kind: "commit", ref: state.latest };
  return undefined;
}
