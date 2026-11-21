import { useState } from "react";
import { uuidv7 } from "@/lib/ids";
import { useProjectBranches } from "@/features/projects/use-project-branches";

/** `alex/` and 8 hex characters from the random end of conversation ID `id`. */
export const defaultBranchName = (id: string) =>
  `alex/${id.replaceAll("-", "").slice(-8)}`;

/**
 * The new conversation's worktree choice. Whether it is on lives in the URL (`enabled`, `setEnabled`); the base and
 * the git branch's name live here, defaulting to the project's current git branch and a name from the next
 * conversation's ID, which is chosen before it is sent.
 */
export function useWorktreeDraft(options: {
  projectId: string | null;
  /** A new conversation in a git project. */
  available: boolean;
  enabled: boolean;
  setEnabled: (enabled: boolean) => void;
}) {
  const [nextId, setNextId] = useState(uuidv7);
  const [draft, setDraft] = useState<{ base?: string; branch?: string }>({});
  const [error, setError] = useState("");
  const enabled = options.available && options.enabled;
  const git = useProjectBranches(enabled ? options.projectId : null);
  const defaultBranch = defaultBranchName(nextId);
  const base = draft.base ?? git.branches?.current ?? "";
  const branch = draft.branch ?? defaultBranch;
  return {
    nextId,
    available: options.available,
    enabled,
    base,
    branch,
    defaultBranch,
    branches: git.branches,
    branchesError: git.error,
    /** Why the server refused the last start's worktree. */
    error,
    setEnabled(value: boolean) {
      setError("");
      options.setEnabled(value);
    },
    setBase(value: string) {
      setError("");
      setDraft((current) => ({ ...current, base: value }));
    },
    setBranch(value: string) {
      setError("");
      setDraft((current) => ({ ...current, branch: value }));
    },
    /** Why sending can't start the worktree yet, or "". */
    blocked() {
      if (!enabled) return "";
      if (git.error) return git.error;
      if (!git.branches) return "Loading git branches…";
      if (!base) return "Choose a base branch for the worktree.";
      if (!branch.trim()) return "Name the worktree's git branch.";
      return "";
    },
    /** Takes the next conversation's ID and what its start asks for; the fields start over for the one after. */
    take() {
      const id = nextId;
      const worktree = enabled ? { base, branch: branch.trim() } : null;
      setNextId(uuidv7());
      setDraft({});
      setError("");
      return { id, worktree };
    },
    /** Puts back a refused start's fields, and the refusal when it was about the worktree. */
    restore(fields: { base: string; branch: string }, reason: string) {
      setDraft(fields);
      setError(reason);
    },
    reset() {
      setNextId(uuidv7());
      setDraft({});
      setError("");
    },
  };
}
export type WorktreeDraft = ReturnType<typeof useWorktreeDraft>;
