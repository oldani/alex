# Phase 5: full-text search

Depends on: phase 3. Independent of phases 4 and 6.

## Goal

The sidebar search finds conversations by title, project, and message text, across
every conversation, without starting any worker.

## References

All paths are under `../pi` (see [The pi repository](README.md#the-pi-repository)).

- p2 (`../pi/apps/p2/`):
  - `plugins/search/db.ts`: FTS5 schema, versioned and rebuilt.
  - `plugins/search/worker.ts`: an indexer with per-conversation catch-up, a commit
    signal, and `indexedMessage`.
  - `plugins/search/server.ts`: `SearchFeed.index`, queries.
  - `plugins/search/query.ts`: `ftsQuery`, which turns keywords into a safe FTS
    query.
  - `plugins/search/contract.ts`.
- Node's `node:sqlite` (`DatabaseSync`) supports FTS5. Chord's store tables don't do
  full text, which is why p2 keeps a separate database.

## Design

- **The index:**
  - `<home>/server/search.sqlite` (0600), opened by the `search` plugin's server
    object as a native (`self.open`), outside the Chord store. It's derived data: a
    schema version change drops and rebuilds it.
  - Tables:
    - `messages(rowid, conversation TEXT, entryId INT, role TEXT, timestamp INT,
      text TEXT, UNIQUE(conversation, entryId))`;
    - `message_search` (FTS5 over `text`, `content='messages'`) with insert and
      delete triggers;
    - `cursors(conversation TEXT PRIMARY KEY, through INT)`.
- **Feeding (worker → server):**
  - The worker's `search` facet (a host-lifetime `local` object) runs an `onLive`
    routine:
    1. Read the server's cursor for this conversation.
    2. Page Durable entries after it (200 at a time).
    3. Send `SearchFeed.index({ conversation, messages, through })`.
    4. Wait for the next entry commit and repeat.
  - The cursor sent stays at the old position until the last page of a range, so an
    interrupted catch-up repeats the range. Indexing is idempotent by `(conversation,
    entryId)`.
  - Index only user and assistant text: the typed text of user entries, and text
    parts of assistant messages. Skip tool results, thinking, and `pi.*` user
    entries other than `pi.user` (compaction summaries).
- **Server API:** `SearchFeed` (`local`, server, host lifetime) with `index(batch)`
  (worker principal only; drops a batch for a deleted conversation).
  - `Search` (remote, owner) with `search({ query, limit? })` returns:
    - `conversations`: IDs whose title or project name contains the query, in
      sidebar order;
    - `messages`: `{ conversation, entryId, role, snippet }` with FTS5 `snippet()`
      and `bm25` order, at most 40 plus a `more` flag.
- **Deleting** a conversation removes its rows and cursor (the `conversations`
  plugin calls `SearchFeed.forget` in its delete).
- **Rebuild:** `Search.rebuild()` (owner) clears everything. It's a persisted job on
  the server, so it survives a restart. Workers re-index the next time they run;
  idle conversations re-index when the job starts each one's worker in turn, one at
  a time, waiting for its first catch-up (p2's `IndexScan.scanned`).
- **Query safety:** never pass user input as raw FTS syntax. Copy `ftsQuery`: it
  splits into words, quotes each, and joins with AND, with prefix match on the last
  word.

## Steps

1. Plugin `search`: `package.json`, `contract.ts` (`SearchFeed`, `Search`, the
   `IndexedMessage` schema), `db.ts`, `query.ts`, `server.ts`, `worker.ts`. Attribute
   p2 in the headers.
2. The `conversations` plugin calls `forget` on delete.
3. **Web:**
   - The sidebar's search box calls `Search.search` with a 150 ms debounce while the
     query is non-empty.
   - Results show matching conversations first, then message hits with the snippet
     (`<mark>` from FTS `snippet` markers rendered safely, not as HTML).
   - Clicking a hit opens `/c/<id>` and scrolls to the entry: the page loads around
     `entryId` through `chat.entries({ min, max })` (`ConversationTranscript` can
     load a gap).
   - The client-side title filter from phase 3 goes away.
4. Settings → General: a "Rebuild search index" button with the job's progress.

## Tests

- **`ftsQuery`:** quotes, operators (`OR`, `NEAR`, `"`), and empty input.
- **The database:**
  - Schema version bump rebuilds.
  - Insert is idempotent.
  - Delete removes from FTS.
  - Snippet and ranking.
- **Feeding**, with real workers and the faux provider:
  - Two conversations; a word in one answer finds that conversation only.
  - Kill the worker mid catch-up; after restart there are no duplicates and nothing
    is missing.
  - Delete removes the hits.
  - Search with every worker stopped still answers.
- **Rebuild:** the job re-indexes a stopped conversation.

## Acceptance

- Search for a word from an old conversation's answer, with no worker running:
  results appear, and opening one scrolls to the message.
- All four checks pass.

## Commits

1. `feat(search): FTS index fed by conversation workers`.
2. `feat(web): message search in the sidebar`.
