import type { Reference } from "@alex/app/v1";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import {
  Reviews,
  type PrepareInput,
  type StartInput,
} from "@plugins/reviews/contract";
import { withContract } from "@/lib/chord";

type Owner = Extract<Reference<typeof Reviews>, { variant: "owner" }>;
const owner = <T>(fn: (ref: Owner) => Promise<T>) =>
  withContract(Reviews, {}, (ref) => {
    if (ref.variant !== "owner") throw new Error("Owner required");
    return fn(ref);
  });
/** Resolves a target in the reviewed conversation's folder and writes the first message; creates nothing. */
export const prepareReview = (input: PrepareInput) =>
  owner((ref) => ref.prepare(input, ctx));
export const startReview = (input: StartInput) =>
  owner((ref) => ref.start(input, ctx));
