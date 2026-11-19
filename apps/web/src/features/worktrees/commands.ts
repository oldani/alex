import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { Worktrees, type WorktreeStatus } from "@plugins/worktrees/contract";
import { withContract } from "@/lib/chord";

export const worktreeStatus = (id: string) =>
  withContract(Worktrees, {}, (ref) => ref.status({ id }, ctx));
export const removeWorktree = (input: {
  id: string;
  deleteBranch: boolean;
  confirmed: WorktreeStatus;
}) => withContract(Worktrees, {}, (ref) => ref.remove(input, ctx));
