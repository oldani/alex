import type {
  ConfirmedLosses,
  Worktree,
  WorktreeStatus,
} from "@plugins/worktrees/contract";
import { Worktrees } from "@plugins/worktrees/contract";
import { contract, createLive } from "@/lib/chord/primitives";
import { context, owner, ready, type Chord } from "./chord";

export type WorktreesData = {
  worktrees: () => readonly Worktree[] | undefined;
  status(id: string): Promise<WorktreeStatus>;
  remove(input: {
    id: string;
    deleteBranch: boolean;
    confirmed: ConfirmedLosses;
  }): Promise<{ branchDeleted: boolean; branchKept?: string }>;
};

export function chordWorktrees(chord: Chord): WorktreesData {
  const held = contract(chord, Worktrees, () => ({}));
  const ref = async () => owner(await ready(held.ref));
  return {
    worktrees: createLive(() => {
      const value = held.ref();
      return value && owner(value).worktrees;
    }),
    status: async (id) => (await ref()).status({ id }, context()),
    remove: async (input) => (await ref()).remove(input, context()),
  };
}
