import {
  ConversationReview,
  ConversationReviews,
  Reviews,
  type PrepareInput,
  type StartInput,
} from "@plugins/reviews/contract";
import { contract, createLive } from "@/lib/chord/primitives";
import { context, owner, ready, type Chord } from "./chord";

export type ReviewsData = ReturnType<typeof chordReviews>;

export function chordReviews(chord: Chord) {
  const held = contract(chord, Reviews, () => ({}));
  const call = async () => owner(await ready(held.ref));
  return {
    /** The review conversation `id()` is; `null` when it isn't one. Call it in a component. */
    useReview(id: () => string | undefined) {
      const review = contract(chord, ConversationReview, () => {
        const value = id();
        return value ? { id: value } : undefined;
      });
      return createLive(() => {
        const ref = review.ref();
        return ref && owner(ref).review;
      });
    },
    /** Conversation `parent()`'s reviews, newest first. Call it in a component. */
    useReviews(parent: () => string | undefined) {
      const reviews = contract(chord, ConversationReviews, () => {
        const value = parent();
        return value ? { parent: value } : undefined;
      });
      return createLive(() => {
        const ref = reviews.ref();
        return ref && owner(ref).reviews;
      });
    },
    /** Resolves the target in the reviewed conversation's folder and writes the first message; creates nothing. */
    prepare: async (input: PrepareInput) =>
      (await call()).prepare(input, context()),
    /** A retry with the same `id` and `requestId` answers the same review. */
    start: async (input: StartInput) => (await call()).start(input, context()),
  };
}
