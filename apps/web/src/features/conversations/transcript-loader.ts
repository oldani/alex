import type { EntryLoader } from "@earendil-works/pi-durable";
import type { Reference } from "@alex/app/v1";
import type { Chat } from "@plugins/chat/contract";
/** Inclusive entry bounds, scoped to this conversation's worker. */
export function entryLoader(
  chat: Pick<Reference<typeof Chat>, "entries">,
): EntryLoader {
  return async (query, limit, ctx) => {
    const page = await chat.entries(
      {
        limit,
        ...(query.minEntryId !== undefined
          ? { min: String(query.minEntryId) }
          : {}),
        ...(query.maxEntryId !== undefined
          ? { max: String(query.maxEntryId) }
          : {}),
        ...(query.order ? { order: query.order } : {}),
      },
      ctx,
    );
    return {
      items: page.items,
      ...(page.next ? { next: { bound: page.next } } : {}),
    };
  };
}
