import { expectGranted, type Reference, type With } from "@alex/app/v1";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import {
  Worktrees,
  WORKTREES_OWNER,
  type ConfirmedLosses,
} from "@plugins/worktrees/contract";
import { withContract } from "@/lib/chord";

type Owner = With<
  Reference<typeof Worktrees>,
  (typeof WORKTREES_OWNER)[number]
>;
const owner = <T>(fn: (ref: Owner) => Promise<T>) =>
  withContract(Worktrees, {}, (ref) =>
    fn(expectGranted(ref, ...WORKTREES_OWNER)),
  );
export const worktreeStatus = (id: string) =>
  owner((ref) => ref.status({ id }, ctx));
export const removeWorktree = (input: {
  id: string;
  deleteBranch: boolean;
  confirmed: ConfirmedLosses;
}) => owner((ref) => ref.remove(input, ctx));
