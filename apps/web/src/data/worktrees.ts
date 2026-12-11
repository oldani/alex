import type { ConversationId } from "@alex/app/v1";
import type { ConfirmedLosses } from "@plugins/worktrees/contract";
import { Worktrees, WORKTREES_OWNER } from "@plugins/worktrees/contract";
import { contract, createLive } from "@/lib/chord/primitives";
import { context, grantedOf, ready, type Chord } from "./chord";

export type WorktreesData = ReturnType<typeof chordWorktrees>;

export function chordWorktrees(chord: Chord) {
  const held = contract(chord, Worktrees, () => ({}));
  const owner = grantedOf(held, ...WORKTREES_OWNER);
  const ref = () => ready(owner);
  return {
    worktrees: createLive(() => owner()?.worktrees),
    status: async (id: ConversationId) =>
      (await ref()).status({ id }, context()),
    remove: async (input: {
      id: ConversationId;
      deleteBranch: boolean;
      confirmed: ConfirmedLosses;
    }) => (await ref()).remove(input, context()),
  };
}
