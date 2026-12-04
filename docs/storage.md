# Storage

The owner's `ALEX_HOME` holds real conversations, and each commit must open a
home that any earlier commit wrote. Code gets no compatibility layers, but
stored data always migrates. This page lists what Alex stores and how to
migrate each kind.

## What counts as a storage change

A commit changes storage when it changes anything that reaches disk:

- A Chord table's columns, key, or indexes, or the schema of a `json(...)`
  column.
- The schema of a persisted Chord state (`defineDocument`).
- The type of a Durable document, including `ChatMeta` in
  `apps/backend/src/app/v1/input.ts`, which is the `alex.conversation` doc.
- A Durable task's input or checkpoint, including its phase names.
- The `data` of a custom Durable entry.
- A stored name: a table name, the `local(...)` object that owns a table or
  state, a state name, a doc kind, a task name, an entry kind, or the
  `alex.durable` storage prefix.
- The format or layout of a file in `ALEX_HOME`, including the
  `worktrees/<id>/<repo name>/` checkouts (see
  [configuration](configuration.md#files-in-alex_home)).
- A browser `localStorage` value.

RPC contract versions are independent of storage versions. Raising a
contract's `version` migrates nothing, and changing stored data doesn't need a
contract change.

## What Alex stores

Paths are relative to `apps/backend/` unless they start with `apps/web/`.

| Data                                                                              | Kind                     | Defined in                                                                   |
| --------------------------------------------------------------------------------- | ------------------------ | ---------------------------------------------------------------------------- |
| `alex.settings-data` table `settings` (v5), `value` (v5)                          | Chord table, JSON column | `plugins/settings/storage.ts`                                                |
| `alex.catalog` table `conversations` (v2), `model` (v1)                           | Chord table, JSON column | `plugins/conversations/storage.ts`                                           |
| `alex.project-data` table `projects` (v1)                                         | Chord table              | `plugins/projects/server.ts`                                                 |
| `alex.worktree-data` table `worktrees` (v1)                                       | Chord table              | `plugins/worktrees/server.ts`                                                |
| `alex.worktree-data` table `worktree_users` (v1)                                  | Chord table              | `plugins/worktrees/server.ts`                                                |
| `alex.review-data` table `reviews` (v1), `target` (v1)                            | Chord table, JSON column | `plugins/reviews/storage.ts`                                                 |
| `alex.review-data` table `review_reports` (v1)                                    | Chord table              | `plugins/reviews/storage.ts`                                                 |
| `alex.provider-data` table `provider_meta` (v1)                                   | Chord table              | `plugins/providers/server.ts`                                                |
| `alex.provider-data` table `enabled_models` (v1), `modelIds` (v1)                 | Chord table, JSON column | `plugins/providers/server.ts`                                                |
| `alex.mcp-data` table `servers` (v1), `config` (v1)                               | Chord table, JSON column | `plugins/mcp/server.ts`, schema in `plugins/mcp/contract.ts`                 |
| `alex.mcp-data` table `oauth_tokens` (v1), `state` (v1, pi-mcp's `McpOAuthState`) | Chord table, JSON column | `plugins/mcp/server.ts`                                                      |
| `alex.artifact-data` tables `artifacts` (v1), `artifact_versions` (v2), worker    | Chord tables             | `plugins/artifacts/tables.ts`                                                |
| `alex.chat-draft` state `alex.draft` (v3), worker                                 | Persisted Chord state    | `plugins/chat/worker.ts`                                                     |
| `alex.chat-comments` state `alex.comments` (v1), worker                           | Persisted Chord state    | `plugins/chat/worker.ts`                                                     |
| `alex.conversation` (v1), type `ConversationMeta`                                 | Durable doc              | `src/harness/conversation-doc.ts`                                            |
| `alex.branches` (v1), absent until the first send or branch                       | Durable doc              | `src/harness/branches-doc.ts`, written by `plugins/chat/branches.ts`         |
| Durable's `pi.tool` (v4) and `pi.generation` (v3), worker                         | Durable tasks            | `@earendil-works/pi-durable` 1.8.0                                           |
| `alex.title` (v1)                                                                 | Durable task             | `plugins/titles/titles.ts`                                                   |
| `alex.user` entry, data `{ requestId }`                                           | Durable entry            | `plugins/chat/worker.ts`, read by `search`                                   |
| `server/search.sqlite` (`SCHEMA_VERSION` 3)                                       | Derived SQLite           | `plugins/search/db.ts`                                                       |
| `devices.json`, `owner-revoked.json`                                              | JSON files               | `src/auth/owner-access.ts`                                                   |
| `auth.json`                                                                       | pi's credentials file    | `src/app/v1/node/credentials.ts`                                             |
| `model-catalog.json` (`version` 1)                                                | Derived JSON cache       | `plugins/providers/catalog.ts`                                               |
| `snapshots.git/`, `snapshot.index` per worker (retired, unread)                   | Git data                 | none                                                                         |
| `alex.voice.mode` (`wake` or `push`; anything else reads as `wake`)               | Browser `localStorage`   | `apps/web/src/state/voice/`                                                  |
| `alex.web2.panel` (`v` 1), the right column's panels                              | Browser `history.state`  | `apps/web/src/state/panel-history.ts`                                        |
| `alex-web2-contract-reload`                                                       | Browser `sessionStorage` | `apps/web/src/lib/chord/connection.ts`                                       |
| `voice/models/`                                                                   | Derived model cache      | `plugins/voice/native/` (downloads again when missing)                       |
| `cache/voice/`                                                                    | Derived helper build     | `plugins/voice/native/` (replaced on source changes or rebuilt when missing) |

Update this table in the commit that adds, removes, or versions stored data.

### Retired names

Removed data stays on disk, unread, until the owner deletes its conversation.
Never reuse these names:

- `alex.files-data` table `files_counted` and state `alex.files-round`. They
  held the snapshot-based change tracking that plain git replaced.
- Browser `localStorage` keys `alex-theme`, `alex.files.width`, and
  `alex.artifacts.width`. The React app wrote them; the Solid app doesn't read
  them.

## Rules

1. **Versions only go up.** Every shape change raises the version, including
   removing a field or a feature. Never reset a version or reuse one.
2. **A committed version is frozen.** Never edit the schema of a version that
   is on `main`, because some home holds data that it wrote. Keep the old definition as a
   named constant (`RowsV1`, `changeV1`) and derive the next version from it.
3. **Every older version migrates.** `migrate` handles every `from` the
   definition has had, checks its result, and throws on any other `from`. It is
   pure, with no I/O, clock, or randomness.
4. **Stored names never change.** A table's address is its host kind, object
   name, and table name, so renaming the `local(...)` object orphans its tables
   and states as surely as renaming the table. The same holds for state names,
   doc kinds, task names, entry kinds, and the `alex.durable` prefix. Ask the
   owner before a rename. It needs a copy step this page doesn't cover.
5. **Readers of logs accept every shape ever written.** Durable entries can't
   be rewritten. Reading old entry shapes is the one compatibility code Alex
   allows.
6. **Derived data resets instead of migrating.** Only data that can be rebuilt
   from other storage or refetched, such as `model-catalog.json`, may reset, and only through its version (see
   [Derived databases](#derived-databases)).
7. **Downgrades are unsupported.** Chord refuses a stored version newer than
   the code's and fails the object, and Durable blocks a newer task. Don't run
   an older commit against a home a newer one wrote. Use a separate
   `ALEX_HOME` to try old commits. Pi Durable 1.8.0 keeps `pi.tool` at v4,
   `pi.generation` at v3, and the stored signal memo shape unchanged. Its
   `StoreStorage` moves the `tasks` and `submissions` tables to v2 (indexed
   strings become plain text) and rewrites old document addresses in
   `chord_documents` as each worker's store opens. This only goes forward:
   Pi 1.6.1 can't open a migrated store, and the migration refuses stored NUL
   or lone surrogates. Going back to Pi 1.6.1 needs the home backup taken
   before the upgrade. Alex's own schemas and versions don't change in 1.8.0:
   the remote contracts' versions rose (ticks replaced variants), but they
   store nothing.
   Pi Durable 1.6.0 migrates its own tool and
   generation task checkpoints. To roll back to Pi 1.5.2, restore both the old
   checkout and a home backup taken before the upgrade.

Chord fingerprints the schemas of tables, JSON columns, and states. If a schema
changes and its version doesn't, Chord marks the owning object `broken` when it
opens. A conversation or a sidebar that stops loading after an upgrade often
has this cause. Durable documents have no schema, so nothing catches a changed
`ConversationMeta`. Raise the doc's version by hand.

## How to migrate each kind

### Chord tables

Change a table with `evolveTable`, which appends the next version. When the
owning object opens, Chord replays each version the store is missing, in
order.

```ts
const RowsV1 = defineTable("conversations", { version: 1, columns, key });
/** Version 2 keeps the create's request ID: a retried create answers its row. */
const Rows = evolveTable(RowsV1, (t) =>
  t.add("requestId", str({ default: "" })),
);
```

- **Add a column** with `t.add`, using `opt(...)` or a `default`. Existing rows
  get the default without a rewrite.
- **Rename or drop a column** with `t.rename` or `t.drop`. Indexes follow.
- **Fill or compute values** with `.rows(patch)` or `.update({ where, set })`.
  The step runs before the object goes live, in chunks of 100 in key order. It
  resumes after a crash and transforms each row exactly once.
- **Add or drop an index** with `t.index` or `t.dropIndex`, after any data
  step.
- **Change a column's type** in one step: add the new column, fill it with
  `.rows`, then drop the old one.
- **Change the key.** `evolveTable` can't. Ask the owner.

The base `defineTable` and every earlier `evolveTable` step stay in the file
forever.

### JSON columns

A `json(...)` cell stores the version it was written at. Raise the column's
version with `t.json(...)` in a new table version, and give it a `migrate`.
Older cells migrate when read, and a write stores the new version. Nothing is
rewritten in bulk.

```ts
export const Rows = evolveTable(RowsV1, (table) =>
  table.json(
    "value",
    json(settingChange, {
      version: 2,
      migrate: (old, from) => {
        // Adding thinkingByModel changes no existing cell; missing settings use defaults.
        if (from !== 1 || !changes.check(old))
          throw new Error(`Cannot migrate settings value from version ${from}`);
        return old;
      },
    }),
  ),
);
```

Chord can't index a JSON column. A key or an indexed value needs a real column.

Chord calls a column's `migrate` once, with the version the cell was stored
at, so the newest `migrate` handles every older version itself.

Settings values are validated on read against `settingFields`: a value that
doesn't match falls back to the setting's default. The `settings` table's
`value` column (v5) is `{ key, value: unknown }`, so adding a setting needs no
version.

### Persisted Chord state

Raise `version` and add `migrate`. A stored value migrates when the object
reads it.

```ts
const Draft = defineDocument("alex.draft", {
  schema: draftSchema,
  version: 3,
  migrate: (old, from) => {
    // v2 added review comments; v3 returns to text-only without downgrading the document.
    const draft = { text: old.text, updatedAt: old.updatedAt };
    if ((from !== 1 && from !== 2) || !draftCheck.check(draft))
      throw new Error(`Cannot migrate draft from version ${from}`);
    return draft;
  },
  persist: true,
  initial: () => ({ text: "", updatedAt: 0 }),
  checkpointWhen: () => true,
});
```

Removing a field still needs a new version. In the example, v3 drops the review
comments that v2 added.

### Durable documents

`defineDoc` takes `version` and `migrate(value, fromVersion)`, like Chord state.
Durable can't see the TypeScript type, so raise the version whenever the type
changes, including when `ChatMeta` changes. When the change only adds an
optional field that readers treat as absent, `migrate` can return the value
unchanged.

### Durable tasks

A stored task keeps its definition's version with its input and checkpoint.
When either changes shape, or a phase is renamed or removed, raise the version
and add `migrate(input, checkpoint, fromVersion)`. It runs when the task is
next picked up. Without it, a task stored by an older version stays blocked
with `migration_failed`.

Tasks outlive restarts, so don't remove a task definition while its tasks may
still be live. Such tasks block as `missing_task`, so ask the owner first.

### Durable entries

Entries are an append-only log with no migration hook. For an existing kind,
add only optional fields, and make every reader, such as chat and search,
handle a missing field. A different shape needs a new kind, and readers keep reading the old
one.

### Derived databases

`server/search.sqlite` holds only data that Alex rebuilds from worker history. To change
its schema, raise `SCHEMA_VERSION` in `plugins/search/db.ts`. The next start
drops the index, and conversations reindex as their workers start. Never store
anything there that can't be rebuilt.

`model-catalog.json` caches catalogs fetched from pi.dev. To change its shape,
raise `FILE_VERSION` in `plugins/providers/catalog.ts`. A file of another
version reads as empty, and the next fetch rewrites it.

### Files in `ALEX_HOME`

JSON files have no framework. Add only optional fields, and read a missing or
invalid one as its default. A format change adds a `version` field. The reader
converts older files and writes the new format back. Don't change `auth.json`,
because it uses pi's credentials format.

## Before you commit a storage change

1. Raise the version and write `migrate` following the section for that kind.
   Keep the earlier definitions.
2. Update the table in [What Alex stores](#what-alex-stores).
3. Run the new code against a copy of a real home, and open an old
   conversation as well as the sidebar and settings:

   ```sh
   cp -R ~/.alex /tmp/alex-check
   ALEX_HOME=/tmp/alex-check PORT=3100 npm run start
   ALEX_HOME=/tmp/alex-check PORT=3100 npm run owner-link
   ```

4. Say in the commit message which stored data changed and how it migrates.
