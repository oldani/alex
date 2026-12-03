import { expectGranted, type Reference, type With } from "@alex/app/v1";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import {
  Reviews,
  REVIEWS_OWNER,
  type PrepareInput,
  type StartInput,
} from "@plugins/reviews/contract";
import { withContract } from "@/lib/chord";

type Owner = With<Reference<typeof Reviews>, (typeof REVIEWS_OWNER)[number]>;
const owner = <T>(fn: (ref: Owner) => Promise<T>) =>
  withContract(Reviews, {}, (ref) => fn(expectGranted(ref, ...REVIEWS_OWNER)));
/** Resolves a target in the reviewed conversation's folder and writes the first message; creates nothing. */
export const prepareReview = (input: PrepareInput) =>
  owner((ref) => ref.prepare(input, ctx));
export const startReview = (input: StartInput) =>
  owner((ref) => ref.start(input, ctx));
