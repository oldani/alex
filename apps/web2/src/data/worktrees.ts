import type { ConfirmedLosses } from "@plugins/worktrees/contract";
import { Worktrees } from "@plugins/worktrees/contract";
import { contract, createLive } from "@/lib/chord/primitives";
import { context, owner, ready, type Chord } from "./chord";

export type WorktreesData = ReturnType<typeof chordWorktrees>;

export function chordWorktrees(chord: Chord) {
  const held = contract(chord, Worktrees, () => ({}));
  const ref = async () => owner(await ready(held.ref));
  return {
    worktrees: createLive(() => {
      const value = held.ref();
      return value && owner(value).worktrees;
    }),
    status: async (id: string) => (await ref()).status({ id }, context()),
    remove: async (input: {
      id: string;
      deleteBranch: boolean;
      confirmed: ConfirmedLosses;
    }) => (await ref()).remove(input, context()),
  };
}
