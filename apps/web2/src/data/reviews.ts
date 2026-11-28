import {
  ConversationReview,
  ConversationReviews,
  Reviews,
  type PrepareInput,
  type Prepared,
  type Review,
  type StartInput,
} from "@plugins/reviews/contract";
import { contract, createLive } from "@/lib/chord/primitives";
import { context, owner, ready, type Chord } from "./chord";

export type ReviewsData = {
  /** The review conversation `id()` is; `null` when it isn't one. Call it in a component. */
  useReview(id: () => string | undefined): () => Review | null | undefined;
  /** Conversation `parent()`'s reviews, newest first. Call it in a component. */
  useReviews(
    parent: () => string | undefined,
  ): () => readonly Review[] | undefined;
  /** Resolves the target in the reviewed conversation's folder and writes the first message; creates nothing. */
  prepare(input: PrepareInput): Promise<Prepared>;
  /** A retry with the same `id` and `requestId` answers the same review. */
  start(input: StartInput): Promise<{ conversationId: string }>;
};

export function chordReviews(chord: Chord): ReviewsData {
  const held = contract(chord, Reviews, () => ({}));
  const call = async () => owner(await ready(held.ref));
  return {
    useReview(id) {
      const review = contract(chord, ConversationReview, () => {
        const value = id();
        return value ? { id: value } : undefined;
      });
      return createLive(() => {
        const ref = review.ref();
        return ref && owner(ref).review;
      });
    },
    useReviews(parent) {
      const reviews = contract(chord, ConversationReviews, () => {
        const value = parent();
        return value ? { parent: value } : undefined;
      });
      return createLive(() => {
        const ref = reviews.ref();
        return ref && owner(ref).reviews;
      });
    },
    prepare: async (input) => (await call()).prepare(input, context()),
    start: async (input) => (await call()).start(input, context()),
  };
}
