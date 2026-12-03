import { useLive, useWatch } from "@earendil-works/chord/react";
import {
  ConversationReview,
  ConversationReviews,
} from "@plugins/reviews/contract";
import { ConversationStatus, STATUS_OWNER } from "@plugins/status/contract";
import { granted } from "@alex/app/v1";
import { useContract, useOptionalHold } from "@/lib/chord";

/** The review conversation `id` is, `null` when it isn't one, `undefined` while loading. */
export function useConversationReview(id: string | undefined) {
  const held = useOptionalHold(ConversationReview, id ? { id } : undefined);
  return useWatch(useLive(held)?.review);
}

/** The reviews of conversation `parent`, newest first; `undefined` while loading. */
export function useConversationReviews(parent: string | undefined) {
  const held = useOptionalHold(
    ConversationReviews,
    parent ? { parent } : undefined,
  );
  return useWatch(useLive(held)?.reviews);
}

/** Which conversations are working now, by ID. */
export function useWorkingConversations() {
  const { ref } = useContract(ConversationStatus, {});
  const statuses = useWatch(granted(ref, ...STATUS_OWNER)?.statuses);
  return (id: string) => !!statuses?.[id]?.working;
}
