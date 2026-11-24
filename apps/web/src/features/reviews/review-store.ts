import { useSyncExternalStore } from "react";
import type { TargetInput } from "@plugins/reviews/contract";

/** A request to open the review dialog for conversation `parent`, with what to fill in. */
export type ReviewRequest = {
  parent: string;
  target?: TargetInput;
  instructions?: string;
  /** Why the last start was refused. */
  error?: string;
};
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
