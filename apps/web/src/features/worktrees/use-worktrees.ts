import { useMemo } from "react";
import { useWatch } from "@earendil-works/chord/react";
import { granted } from "@alex/app/v1";
import {
  Worktrees,
  WORKTREES_OWNER,
  type Worktree,
} from "@plugins/worktrees/contract";
import { useContract } from "@/lib/chord";

const empty: Worktree[] = [];

/** Every worktree, ready or removed, and each one by its conversation's ID. */
export function useWorktrees() {
  const { ref, error } = useContract(Worktrees, {});
  const list = useWatch(granted(ref, ...WORKTREES_OWNER)?.worktrees);
  const worktrees = list ?? empty;
  const byId = useMemo(
    () => new Map(worktrees.map((worktree) => [worktree.id, worktree])),
    [worktrees],
  );
  return {
    worktrees,
    loading: list === undefined,
    error,
    /** The worktree of conversation `id`, if it has or had one. */
    of: (id: string | undefined) => (id ? byId.get(id) : undefined),
    reload: () => ref?.retry(),
  };
}
export type WorktreesData = ReturnType<typeof useWorktrees>;
