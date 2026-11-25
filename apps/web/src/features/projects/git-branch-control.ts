/** What the composer's git branch control does. */
export type GitBranchControl =
  /** Checks out the picked git branch in the project's checkout; `busy`, when set, says why it can't now. */
  | { kind: "switch"; projectId: string; busy: string }
  /** Picks the git branch a new worktree starts from; the checkout stays as it is. */
  | {
      kind: "base";
      projectId: string;
      base: string;
      setBase: (name: string) => void;
    }
  /** Shows the git branch only, saying why. */
  | { kind: "fixed"; reason: string };
