import type { Reference } from "@alex/app/v1";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { Worktrees, type ConfirmedLosses } from "@plugins/worktrees/contract";
import { withContract } from "@/lib/chord";

type Owner = Extract<Reference<typeof Worktrees>, { variant: "owner" }>;
const owner = <T>(fn: (ref: Owner) => Promise<T>) =>
  withContract(Worktrees, {}, (ref) => {
    if (ref.variant !== "owner") throw new Error("Owner required");
    return fn(ref);
  });
export const worktreeStatus = (id: string) =>
  owner((ref) => ref.status({ id }, ctx));
export const removeWorktree = (input: {
  id: string;
  deleteBranch: boolean;
  confirmed: ConfirmedLosses;
}) => owner((ref) => ref.remove(input, ctx));
