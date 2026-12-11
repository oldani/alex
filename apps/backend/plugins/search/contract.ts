// Adapted from pi/apps/p2/plugins/search/contract.ts (MIT).
import {
  local,
  remote,
  method,
  obj,
  str,
  int,
  bool,
  arr,
  nullable,
  opt,
  oneOf,
  serverHost,
  conversationSummarySchema,
  type Static,
  type ConversationId,
  type ProjectId,
} from "@alex/app/v1";

const role = oneOf(["user", "assistant"]);
/** One user or assistant message of a branch, as indexed. */
export const indexedMessageSchema = obj({
  entryId: int({ min: 1 }),
  role,
  timestamp: int(),
  text: str(),
});
export type IndexedMessage = Static<typeof indexedMessageSchema>;

/** A message match: a bounded snippet whose matches are marked with `\u0002`…`\u0003` (text, never HTML). */
const messageHit = {
  conversation: str<ConversationId>(),
  entryId: int(),
  branch: int({ min: 1 }),
  role,
  snippet: str(),
};
export const messageHitSchema = obj(messageHit);
export type MessageHit = Static<typeof messageHitSchema>;

export const searchResultsSchema = obj({
  /** Up to 40 conversation matches (recent conversations for an empty palette query). */
  conversations: arr(conversationSummarySchema),
  /** Best message matches first (bm25), at most 40, each with its conversation's title and project. */
  messages: arr(
    obj({ ...messageHit, title: str(), projectId: nullable(str<ProjectId>()) }),
  ),
  /** More messages matched than were answered. */
  more: bool(),
});
export type SearchResults = Static<typeof searchResultsSchema>;

/**
 * The cursors a worker catches up from, one per branch: the branch's entries up to `through` are indexed (a branch
 * without one: none). `epoch` changes when the index is cleared: a batch from an older epoch is refused, so an
 * interrupted catch-up never moves a fresh cursor past missing entries.
 */
const cursorsSchema = obj({
  epoch: str(),
  branches: arr(obj({ branch: int({ min: 1 }), through: int() })),
});
const batch = {
  epoch: str(),
  /** The branch whose own entries hold the messages. */
  branch: int({ min: 1 }),
  messages: arr(indexedMessageSchema, { maxItems: 1000 }),
  /** The branch's cursor after this batch: every entry up to it was sent in this batch or an earlier one. */
  through: int(),
};
/** `false`: the batch was refused (another epoch); read the cursor again. */
const accepted = obj({ accepted: bool() });

/**
 * The full-text index (server, host lifetime, `server/search.sqlite`). Derived: a schema change drops it, and workers
 * catch up from their cursors at their next start.
 */
export const SearchIndex = local("alex.search-index", {
  version: 1,
  params: {},
  members: {
    cursors: method(
      obj({ conversation: str<ConversationId>() }),
      cursorsSchema,
    ),
    index: method(
      obj({ conversation: str<ConversationId>(), ...batch }),
      accepted,
    ),
    /** Drops a deleted conversation's messages and cursors. */
    forget: method(obj({ conversation: str<ConversationId>() })),
    /** Matches of `match`, an `ftsQuery` expression (never raw input). */
    /** Matches among `conversations` only (the search's scope): the limit and `more` apply within it. */
    messages: method(
      obj({
        match: str(),
        conversations: arr(str(), { maxItems: 1_000_000 }),
        limit: int({ min: 1, max: 40 }),
      }),
      obj({ hits: arr(messageHitSchema), more: bool() }),
    ),
  },
});

/** A conversation worker's feed into the index; its conversation comes from its principal. */
export const SearchFeed = remote("alex.search-feed", {
  // 2: a new base (ticks replaced variants; older versions are refused, their pages reload).
  version: 2,
  params: {},
  hostAddress: serverHost,
  methods: {
    cursors: method(obj({}), cursorsSchema),
    index: method(obj(batch), accepted),
  },
});

/** Search over conversation titles, project names and message text (owners). */
export const Search = remote("alex.search", {
  // 3: a new base (ticks replaced variants; older versions are refused, their pages reload).
  version: 3,
  params: {},
  hostAddress: serverHost,
  methods: {
    search: method(
      obj({
        query: str({ max: 500 }),
        /** Skip message search and show recent conversations for an empty query. */
        mode: opt(oneOf(["conversations"])),
        limit: opt(int({ min: 1, max: 40 })),
        /** Only these projects (`null`: conversations without one); absent: every conversation. */
        projects: opt(arr(nullable(str<ProjectId>()), { maxItems: 500 })),
      }),
      searchResultsSchema,
    ),
  },
});
