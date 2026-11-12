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
  conversationHost,
  type Static,
} from "@alex/app/v1";

const role = oneOf(["user", "assistant"]);
/** One user or assistant message of a conversation, as indexed. */
export const indexedMessageSchema = obj({
  entryId: int({ min: 1 }),
  role,
  timestamp: int(),
  text: str(),
});
export type IndexedMessage = Static<typeof indexedMessageSchema>;

/** A message match: a bounded snippet whose matches are marked with `\u0002`…`\u0003` (text, never HTML). */
const messageHit = {
  conversation: str(),
  entryId: int(),
  role,
  snippet: str(),
};
export const messageHitSchema = obj(messageHit);
export type MessageHit = Static<typeof messageHitSchema>;

/** What a result shows of its conversation: enough to render it without the sidebar's list (which holds 500). */
const conversationSummary = {
  id: str(),
  title: str(),
  projectId: nullable(str()),
};
export const searchResultsSchema = obj({
  /** Conversations whose title or project name contains the query, in sidebar order (at most 40). */
  conversations: arr(obj(conversationSummary)),
  /** Best message matches first (bm25), at most 40, each with its conversation's title and project. */
  messages: arr(
    obj({ ...messageHit, title: str(), projectId: nullable(str()) }),
  ),
  /** More messages matched than were answered. */
  more: bool(),
});
export type SearchResults = Static<typeof searchResultsSchema>;

/** A running rebuild: conversations scanned out of all. */
export const rebuildSchema = nullable(obj({ done: int(), total: int() }));
export type RebuildProgress = Static<typeof rebuildSchema>;

/**
 * The cursor a worker catches up from: entries up to `through` are indexed. `epoch` changes when the index is cleared:
 * a batch from an older epoch is refused, so an interrupted catch-up never moves a fresh cursor past missing entries.
 */
const cursorSchema = obj({ through: int(), epoch: str() });
const batch = {
  epoch: str(),
  messages: arr(indexedMessageSchema, { maxItems: 1000 }),
  /** The cursor after this batch: its last entry (every earlier entry was sent before it). */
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
    rebuild: rebuildSchema,
    cursor: method(obj({ conversation: str() }), cursorSchema),
    index: method(obj({ conversation: str(), ...batch }), accepted),
    /** Drops a deleted conversation's messages and cursor. */
    forget: method(obj({ conversation: str() })),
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
    /** Clears the index and re-indexes every conversation, one worker at a time (a persisted job). */
    startRebuild: method(obj({})),
  },
});

/** A conversation worker's feed into the index; its conversation comes from its principal. */
export const SearchFeed = remote("alex.search-feed", {
  version: 1,
  params: {},
  hostAddress: serverHost,
  variants: {
    worker: {
      methods: {
        cursor: method(obj({}), cursorSchema),
        index: method(obj(batch), accepted),
      },
    },
  },
});

/** Search over conversation titles, project names and message text (owners). */
export const Search = remote("alex.search", {
  version: 1,
  params: {},
  hostAddress: serverHost,
  variants: {
    owner: {
      state: { rebuilding: rebuildSchema },
      methods: {
        search: method(
          obj({
            query: str({ max: 500 }),
            limit: opt(int({ min: 1, max: 40 })),
            /** Only these projects (`null`: conversations without one); absent: every conversation. */
            projects: opt(arr(nullable(str()), { maxItems: 500 })),
          }),
          searchResultsSchema,
        ),
        /** Starts a rebuild (answers once started); `rebuild` shows its progress. */
        rebuild: method(obj({})),
      },
    },
  },
});

/** A conversation worker's indexer, as the server's rebuild drives it (server principal only). */
export const IndexScan = remote("alex.search-scan", {
  version: 1,
  params: { conversation: str() },
  hostAddress: conversationHost,
  variants: {
    server: {
      methods: {
        /** Catches up from the server's cursor now; resolves once that scan committed. */
        scan: method(obj({})),
      },
    },
  },
});
