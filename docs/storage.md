# Storage

`ALEX_HOME` holds the owner's real conversations. Every commit must open a home
that any earlier commit wrote. Code gets no compatibility layers, but stored
data always migrates.

## Anything that reaches disk is a storage change

A commit changes storage when it changes one of these:

- The columns, key, or indexes of a Chord table, or the schema of a
  `json(...)` column.
- The schema of a persisted Chord state (`defineDocument`).
- The type of a Durable doc. `ChatMeta` in `apps/backend/src/app/v1/input.ts`
  counts, because it's the `alex.conversation` doc.
- The input, checkpoint, or phase names of a Durable task.
- The `data` of a custom Durable entry.
- A stored name. Stored names are table names, `local(...)` object names,
  state names, doc kinds, task names, entry kinds, and the `alex.durable`
  prefix.
- The format or layout of a file in `ALEX_HOME`. See
  [Other files in `ALEX_HOME`](#other-files-in-alex_home).
- A browser `localStorage` value.

RPC contract versions are separate from storage versions. Raising a contract's
version migrates nothing.

## What Alex stores

Paths are relative to `apps/backend/` unless they start with `apps/web/`.
Update this table in the commit that adds, removes, or versions stored data.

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
| Durable's `pi.tool` (v4) and `pi.generation` (v3), worker                         | Durable tasks            | `@earendil-works/pi-durable` 1.9.1                                           |
| `alex.title` (v1)                                                                 | Durable task             | `plugins/titles/titles.ts`                                                   |
| `alex.user` entry, data `{ requestId }`                                           | Durable entry            | `plugins/chat/worker.ts`, read by `search`                                   |
| `server/search.sqlite` (`SCHEMA_VERSION` 3)                                       | Derived SQLite           | `plugins/search/db.ts`                                                       |
| `devices.json`, `owner-revoked.json`                                              | JSON files               | `src/auth/owner-access.ts`                                                   |
| `auth.json`                                                                       | pi's credentials file    | `src/app/v1/node/credentials.ts`                                             |
| `model-catalog.json` (`version` 1)                                                | Derived JSON cache       | `plugins/providers/catalog.ts`                                               |
| `snapshots.git/`, `snapshot.index` per worker (retired, unread)                   | Git data                 | none                                                                         |
| `alex.voice.mode` (`wake` or `push`; anything else reads as `wake`)               | Browser `localStorage`   | `apps/web/src/state/voice/`                                                  |
| `alex.text-size` (`small` to `largest`; anything else reads as `default`)         | Browser `localStorage`   | `apps/web/src/state/text-size.ts`                                            |
| `alex.web2.panel` (`v` 1), the right column's panels                              | Browser `history.state`  | `apps/web/src/state/panel-history.ts`                                        |
| `alex-web2-contract-reload`                                                       | Browser `sessionStorage` | `apps/web/src/lib/chord/connection.ts`                                       |
| `voice/models/`                                                                   | Derived model cache      | `plugins/voice/native/` (downloads again when missing)                       |
| `cache/voice/`                                                                    | Derived helper build     | `plugins/voice/native/` (replaced on source changes or rebuilt when missing) |

### Other files in `ALEX_HOME`

Directories have mode 0700. Databases and secrets have mode 0600.

- `owner-key` is the HMAC signing key.
- `owner-token.txt` holds the newest startup link.
- `server/store.sqlite` holds the server's Chord tables listed above.
- `workers/conversation/<id>/store.sqlite` holds one conversation's Chord and
  Durable data.
- `scratch/<id>/` is the folder of a conversation without a project.
- `worktrees/<id>/<repo name>/` is a conversation's worktree. It stays until
  the owner removes it.
- `cache/` holds the worker base and the Node compile cache. Alex rebuilds
  both at startup.
- `logs/conversation-<id>.log` holds worker output. Alex rotates it at 1 MiB
  and keeps one previous file.

### Retired names

Retired data stays on disk, and Alex no longer reads it. Never reuse these
names:

- The `alex.files-data` table `files_counted` and the `alex.files-round`
  state. They held the snapshot change tracking that plain Git replaced.
- The `localStorage` keys `alex-theme`, `alex.files.width`, and
  `alex.artifacts.width`. The old React app wrote them.

## Rules

1. **Versions only go up.** Every shape change raises the version, removals
   included.
2. **Committed versions are frozen.** Some home holds data that a committed
   version wrote. Keep the old definition as a named constant, such as
   `RowsV1`, and derive the next version from it.
3. **Every older version migrates.** `migrate` handles every earlier `from`,
   checks its result, and throws on any other `from`. It's pure, so it uses no
   I/O, clock, or randomness.
4. **Stored names never change.** A table's address includes the name of its
   `local(...)` object, so renaming the table or the object orphans the data.
   The same holds for states, doc kinds, tasks, entry kinds, and
   `alex.durable`. Ask the owner before any rename.
5. **Log readers accept every shape ever written.** Durable entries can't be
   rewritten.
6. **Only derived data resets.** It resets through its version. See
   [Derived data](#derived-data).
7. **Downgrades are unsupported.** Chord fails an object whose stored version
   is newer than the code's, and Durable blocks a newer task. To try an old
   commit, use a separate `ALEX_HOME`.

Chord fingerprints the schemas of tables, JSON columns, and states. If a schema
changes and its version doesn't, Chord marks the owning object `broken` when it
opens. That is a common reason for a sidebar or conversation that stops
loading after an upgrade. Durable docs have no schema check, so raise the
version of `ConversationMeta` by hand.

### Pi upgrades that changed storage

- Pi 1.9.1 moves Durable's `pi.live` doc to v4. A stored retry backoff gets
  `from`, set to its `at`. Task versions and Alex's own schemas didn't change.
- Pi 1.8.0 moves the `tasks` and `submissions` tables to v2. It also rewrites
  old document addresses in `chord_documents` when each worker's store opens.
  The migration goes forward only. Pi 1.6.1 can't open a migrated store, and
  the migration refuses stored NUL characters and lone surrogates. To roll
  back, restore a home backup taken before the upgrade. Task versions and
  Alex's own schemas didn't change.
- Pi 1.6.0 migrates its own tool and generation checkpoints. To roll back to
  Pi 1.5.2, restore both the old checkout and a home backup taken before the
  upgrade.

## How to migrate each kind

### Chord tables

Change a table with `evolveTable`, which appends the next version. When the
owning object opens, Chord replays each missing version in order. Keep the
base `defineTable` and every earlier step.

```ts
const RowsV1 = defineTable("conversations", { version: 1, columns, key });
/** Version 2 keeps the create's request ID: a retried create answers its row. */
const Rows = evolveTable(RowsV1, (t) =>
  t.add("requestId", str({ default: "" })),
);
```

- To add a column, use `t.add` with `opt(...)` or a `default`. Existing rows
  get the default without a rewrite.
- To rename or drop a column, use `t.rename` or `t.drop`. Indexes follow.
- To fill or compute values, use `.rows(patch)` or `.update({ where, set })`.
  Chord runs the step before the object goes live, in chunks of 100 rows. The
  step resumes after a crash and changes each row exactly once.
- To add or drop an index, use `t.index` or `t.dropIndex` after any data step.
- To change a column's type, add a new column, fill it with `.rows`, and then
  drop the old column.
- `evolveTable` can't change the key. Ask the owner.

### JSON columns

Each `json(...)` cell stores the version it was written at. To change the
shape, raise the column's version with `t.json(...)` in a new table version,
and add a `migrate`.

- Chord migrates a cell when it reads it. A write stores the new version.
  Nothing is rewritten in bulk.
- Chord calls `migrate` once, with the stored version. The newest `migrate`
  must handle every older version.
- Chord can't index a JSON column. A key or an indexed value needs a real
  column.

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

Each settings value has the shape `{ key, value: unknown }` (v5). Alex checks
each value against `settingFields` on read and falls back to the default, so
adding a setting needs no new version.

### Persisted Chord state

Raise `version` and add a `migrate`. Chord migrates a stored value when the
object reads it. Removing a field still needs a new version, as v3 shows here.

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

### Durable docs

- `defineDoc` takes a `version` and a `migrate(value, fromVersion)`.
- Durable can't see the TypeScript type. Raise the version whenever the type
  changes, including `ChatMeta`.
- For a new optional field that readers treat as absent, `migrate` can return
  the value unchanged.

### Durable tasks

- When the input, the checkpoint, or the phases change, raise the version and
  add a `migrate(input, checkpoint, fromVersion)`. Without it, Durable blocks
  older tasks with `migration_failed`.
- Don't remove a task definition while its tasks may still be live. Durable
  blocks them as `missing_task`. Ask the owner first.

### Durable entries

- Entries form an append-only log with no migration hook.
- For an existing kind, add only optional fields. Make every reader, such as
  chat and search, handle a missing field.
- A different shape needs a new kind. Readers keep reading the old kind.

### Derived data

- To change `server/search.sqlite`, raise `SCHEMA_VERSION` in
  `plugins/search/db.ts`. The next start drops the index, and conversations
  reindex as their workers start. Store only data that Alex can rebuild.
- To change `model-catalog.json`, raise `FILE_VERSION` in
  `plugins/providers/catalog.ts`. Alex reads a file of another version as
  empty, and the next fetch rewrites it.

### Files in `ALEX_HOME`

- Add only optional fields. Read a missing or invalid field as its default.
- A format change adds a `version` field. The reader converts older files and
  writes the new format back.
- Never change `auth.json`. It uses pi's credentials format.

## Before you commit a storage change

1. Raise the version and write the `migrate`. Keep the earlier definitions.
2. Update [What Alex stores](#what-alex-stores).
3. Copy a real home, run the new code against the copy, and open an old
   conversation, the sidebar, and Settings:

   ```sh
   cp -R ~/.alex /tmp/alex-check
   ALEX_HOME=/tmp/alex-check PORT=3100 npm run start
   ALEX_HOME=/tmp/alex-check PORT=3100 npm run owner-link
   ```

4. In the commit message, say which stored data changed and how it migrates.
