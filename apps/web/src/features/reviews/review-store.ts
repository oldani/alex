import { useSyncExternalStore } from "react";
import type { ReviewTarget, TargetInput } from "@plugins/reviews/contract";
import type { ModelSelection, ThinkingLevel } from "@plugins/settings/contract";

/** A request to open the review dialog for conversation `parent`, with what to fill in. */
export type ReviewRequest = {
  parent: string;
  target?: TargetInput;
  instructions?: string;
  autoReport?: boolean;
  model?: { model: ModelSelection; thinking: ThinkingLevel };
  /** Why the last start was refused. */
  error?: string;
};

/** What the owner chose in the dialog, kept with a start so a refused one reopens the dialog exactly as it was. */
export type ReviewDraft = {
  target: TargetInput;
  instructions: string;
  autoReport: boolean;
};

/** A review's start: the conversation it reviews, the prepared target, and the owner's draft. */
export type ReviewStart = {
  readonly parent: string;
  readonly target: ReviewTarget;
  readonly draft: ReviewDraft;
};

/** The dialog request that puts back a refused start, with why it was refused. */
export function refusedReview(
  review: ReviewStart,
  model: { model: ModelSelection; thinking: ThinkingLevel },
  error: string,
): ReviewRequest {
  return { parent: review.parent, ...review.draft, model, error };
}
let request: ReviewRequest | undefined;
const listeners = new Set<() => void>();
const set = (next: ReviewRequest | undefined) => {
  request = next;
  for (const listener of [...listeners]) listener();
};
/** Opens the review dialog; the composer, the header, and the Changes panel all open it. */
export const openReview = (next: ReviewRequest) => set(next);
export const closeReview = () => set(undefined);
export function useReviewRequest() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    () => request,
  );
}
