import type {
  ConversationTranscript,
  ConversationView,
  EntryId,
  EntryLoader,
} from "@earendil-works/pi-durable";
import type { Context } from "@earendil-works/chord/context";
import type { Reference } from "@alex/app/v1";
import type { Transcript } from "@plugins/chat/contract";
/** Inclusive entry bounds, scoped to one branch of this conversation's worker. */
export function entryLoader(
  transcript: Pick<Reference<typeof Transcript>, "entries">,
): EntryLoader {
  return async (query, limit, ctx) => {
    const page = await transcript.entries(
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

/** Entries loaded on each side of a search hit. */
const AROUND = 25;

/**
 * Adds the entries around `entryId` to `transcript` (a search hit far back in history): what lies between them and
 * what it held becomes a gap ("Load missing messages"). `view` is the newest view merged; it is merged again last,
 * so the transcript keeps following it.
 */
export async function loadAround(
  transcript: ConversationTranscript,
  branch: Pick<Reference<typeof Transcript>, "entries">,
  view: ConversationView,
  entryId: number,
  ctx: Context,
) {
  const [earlier, later] = await Promise.all([
    branch.entries(
      { max: String(entryId), order: "descending", limit: AROUND },
      ctx,
    ),
    branch.entries(
      { min: String(entryId + 1), order: "ascending", limit: AROUND },
      ctx,
    ),
  ]);
  const entries = [...[...earlier.items].reverse(), ...later.items];
  const oldest = entries[0];
  if (!oldest) return transcript.merge(view);
  // The view's own `before` belongs to its window, not this one: without an earlier page, this window starts the
  // conversation and has none.
  const { before: _before, ...rest } = view;
  transcript.merge({
    ...rest,
    entries,
    ...(earlier.next ? { before: (oldest.id - 1) as EntryId } : {}),
  });
  return transcript.merge(view);
}
