# Architecture

Alex runs a coding agent on the owner's computer and serves a web UI for it.
The main design choice is that each conversation runs in its own worker process,
separate from the shared server state. Reading the sidebar or searching never
starts an agent.

The backend runs TypeScript source on Node.js >=22.19.0. Vite builds the React,
Tailwind, and shadcn web app. Chord v2 and the pi packages are pinned to 1.5.2.

## Hosts and plugins

The browser is an unaddressed Chord client host. One cookie-authenticated
WebSocket at `/chord` connects it to the server host. The server routes
conversation contracts over IPC to one worker host per conversation.

```text
browser ── /chord ──▶ server host            server/store.sqlite, auth.json
                        └─ IPC ──▶ worker    workers/conversation/<id>/store.sqlite
```

`apps/backend/src/server.ts` wires `createHttp`, `createPlugins`, and
`createHost` directly instead of using the application kit's `startServer`.
`apps/backend/src/hosts/identities.ts` defines the host kinds and principals.

Features live in plugins under `apps/backend/plugins/<feature>/`. A plugin has
a `server.ts` facet, a `worker.ts` facet, or both, and defines its contracts in
`contract.ts`. Chord builds each facet with esbuild against shared host
packages, so plugins are not npm workspaces.

Plugins import the versioned API `@alex/app/v1`. The `/node`, `/server`, and
`/worker` subpaths hold Node-only code. `packages/app/v1` is a symlink to
`apps/backend/src/app/v1`, because Node package exports cannot point outside
the package with `../`.

Backend host code, scripts, and tests use the subpath imports in
`apps/backend/package.json` (`#src/*`, `#plugins/*`, and `#support/*` for
`test/support/`) instead of `../` paths. Plugins can't use them: a Biome rule in
`biome.json` rejects `#` imports under `apps/backend/plugins/`.

Chord's watcher marks changed plugins but nothing applies them yet. Base-code
changes need a server restart, because the worker base is built once per server
start. [Hot reload](roadmap.md#hot-reload) is the next planned work.

## Shared state on the server

Host-lifetime `local` objects own the shared tables and natives. Owner-only
`remote` views expose them to browsers, through live queries for tables and
`self.follow` for native state.

Settings keeps its original v1 table definition and evolves its JSON value column
to v2 for `thinkingByModel`, v3 for `compaction`, and v4 when `compaction`
became an on/off switch (a v3 policy keeps its `enabled` value). Other values are
unchanged; a new setting starts at its default. **Settings → General** sets the
harness's tool execution (parallel or sequential), its steering and follow-up
queue modes, and whether it compacts automatically, with Durable's default
thresholds. Workers read them at each turn. RPC contract versions are independent of persisted
table and JSON-column versions: changing a contract alone cannot migrate storage.
[Storage](storage.md) lists everything Alex stores and how each kind migrates.

Each browser's views use the principal key `owner:<device>`, not one shared
`owner` key. In Chord 1.5.2, `host.revoke` ends an object through the principal
that created it. With a shared key, signing out one phone would close every
browser's views.

The sidebar reads the `alex.catalog:conversations` table. Its live query holds
the newest 500 rows. `page` returns older rows, and `get` reads any row, which is
how the page tells a deleted conversation from a crashed one. Each row shows the
project and title without a status icon. On hover or keyboard focus, the row
shows Settle (or Reopen for settled conversations) without navigating away; on
touch devices the action remains visible. Conversation hover highlights are square,
and the action uses subdued sidebar text that brightens on hover without a
background. On pointer devices it fades promptly between rows; keyboard focus
reveals it too.

The page picks the conversation ID (UUIDv7) before it creates the conversation.
That lets the page open the conversation at once and hold `Chat` while the create
call runs. Repeating a create with the same request ID returns the existing row.
If the first send fails, Alex removes the row, the worker data, and any scratch
folder. Alex never deletes project folders. Removing a project in
**Settings → Projects** deletes only its row: each conversation keeps the `cwd`
it was created with, and the sidebar labels its project "Project removed".

The Add project folder browser fetches a folder on its first visit without a
navigation delay, then reuses that listing for the rest of the picker session.
Requested and canonical paths share the listing, so going up or revisiting a
folder needs no server call. Closing the picker discards its in-memory listings;
reopening starts fresh. There are no timers, background refreshes, or persisted
folder listings. Navigation is represented as loading, ready (with its listing),
or failed. Adding a project separately tracks idle, saving, failure, or an
existing-project result; the duplicate project's ID belongs to that result, not
to independent UI state. Changing the path clears add feedback without clearing
an in-flight save. The typed path and keyboard highlight remain independent of
these request states.

## Conversation workers

Each worker has its own Chord store and one Durable conversation, opened with
`StoreStorage.open(store, "alex.durable", ctx)` beside Chord's records. The
worker opens Durable paused and calls `resume()` only after all plugin facets
load. Replay would otherwise start before the tools and providers it needs exist.

Before it opens Durable, the worker waits for the providers plugin to contribute
`HarnessConfig`, the one model configuration: the provider catalog with its
credentials, and the harness settings. Plugin load does not wait for the
server's `Settings`, which the providers plugin depends on, so without this wait
a first send could find no configuration. If none arrives, Chord's ready timeout
(60 seconds) fails the worker start. The conversation's own model is
in its metadata. Each send looks that model up in the configuration, and reports
an unknown model separately from a provider that is not signed in.

Workers read settings, models, and extensions through registries at each use
(`HarnessConfig`, `Extensions`), so a settings change applies on the next turn
without a restart.

Workers report catalog and status changes to the server. The server takes the
conversation ID and generation from the worker's principal and ignores reports
from an older generation, so a slow report from a replaced worker cannot
overwrite newer state.

A worker stops after five minutes with no holds, calls, or Durable tasks. A
crashed worker restarts for its holders up to five times in 60 seconds. After
that, the page shows **Retry**.

## Conversation file changes

The `files` worker plugin tracks which files a conversation changed, using git
snapshots of the folder. Snapshots live in a bare repository in the worker's
folder (`snapshots.git`, with its own `snapshot.index`). It borrows the
project's objects through alternates and never writes the project's index,
config, refs, or objects. Deleting the conversation deletes it, so there is no
cleanup job.

- Each model request starts a snapshot. The tool round that follows compares it
  with a snapshot taken after its tools, so `bash` and nested codemode writes
  count too. The open round's start is persisted, so a worker restart mid-round
  still attributes it.
- A file counts once a tool round changes it. Its base is the tree before that
  round. From then on, its diff is that base against the file on disk. Moving
  HEAD alone (checkout, pull, reset) is not authoring. Commits made during a
  round are.
- A run's first request takes the start snapshot; each later round in the run
  starts from the previous round's end, so a run with several rounds costs one
  snapshot per round. A request after an aborted round drops it, so its start
  can't claim idle edits.
- Edits made while the conversation is idle never count. While the files panel
  is open, its view watches the folder and git HEAD/index, so counted files
  show later edits. Watcher failures fall back to five-second refreshes.
- Limits: untracked files over 2 MiB are not snapshotted, contents over 1 MiB
  are not loaded, and a diff batch holds at most 50 files or 4 MiB. Each one
  left out can be loaded on its own.
- Reads reject traversal, `.git`, and symlinks that leave the folder.

Owner-only `ConversationFiles` exposes the changes, listings, reads, and diffs.
Its `watch` param says whether the holder keeps the folder watched. The files
native opens immediately and reads the live harness registry without waiting
for `HarnessHost`, so its hooks are published before the first model request.

## File views

`edit` and `write` tool cards render their patch or file with Pierre, loaded
only when expanded. Pierre uses a two-worker highlighter pool, wrapped unified
diffs, and light/dark Pierre themes. Files, diffs, and worker pools explicitly
select the Highlights backend. Codemode scripts lazily load `@pierre/highlights`
and keep an isolated live tokenizer per mounted script, incrementally updating
streamed code and disposing it on unmount. Both surfaces use Pierre light/dark
palettes. Shiki remains a transitive Pierre dependency, not an app highlighter.
Pierre is split out of the initial bundle; ESM workers keep unused backends lazy.
The service worker caches scripts on demand instead of precaching every backend.

`/c/<id>/files` keeps chat mounted beneath a full-page phone view and beside a
resizable desktop panel. The panel switches between the conversation's changes,
a searchable Pierre tree, and file/diff views. Tablet widths close the sidebar
to leave room for both panes. Direct file URLs pass through the same
owner-gated HTML route, even when the filename has an extension. The
snapshot `revision` reloads contents even when an edit leaves its line counts
unchanged.

## Message delivery

A new conversation needs an explicit model (or a saved default). Alex never picks
a model on its own or substitutes one when a choice is unavailable.

The composer picks both in one control. On a desktop, ↑↓ moves through models, ←→
sets the highlighted model's thinking level, and ↵ uses both; clicking a meter bar
does the same with a mouse. On a phone, the picker is a bottom sheet: tap a model,
tap a level, then confirm. Each model keeps the level it was last used with in the
`thinkingByModel` setting, so changing one model's thinking leaves the others
alone. A model without one uses the current level (which starts from the default
thinking setting), else medium, clamped to the levels the model supports.
Settings uses the same picker for the default model and thinking; clearing it
blanks both, so each new conversation starts unchosen.

The composer has no stop button; Escape in the message input stops a running
conversation. Sending while it runs steers it, or queues a follow-up with Alt+Enter.

The browser outbox shows a message before the server accepts it, then sends
messages in order with UUIDv7 request IDs. The request ID makes `Chat.send`
idempotent, so a retry after a dropped connection never sends twice. A refusal,
or six failed tries, returns the text to the composer.

Drafts live in the worker as the `alex.draft` document, so a draft follows the
owner between devices. An accepted send clears the draft only if the draft text
still matches. Its persisted schema is v3: v1 text-only and v2 review-comment
drafts migrate by preserving text and timestamp and dropping the removed review
comments. Persisted versions must advance, never reset when a feature is removed.

## Search index

Search uses its own database, `server/search.sqlite`, because everything in it
can be rebuilt from worker history. Keeping it separate means search never starts
a worker, and losing the index loses no conversation data.

Each worker feeds its entries to the server in pages of 200, and the server keeps
a cursor per conversation. Durable commits entries in ID order, so an interrupted
scan resumes without gaps. Indexing runs automatically when a worker starts and
after each entry commit; there is no manual rebuild action. After an index reset,
inactive conversations catch up when their workers next start.
The index holds user and assistant text only, not tool
results, thinking, or compaction summaries. `ftsQuery` quotes each query word, so
raw FTS5 syntax never reaches SQLite.

## Credentials

`auth.json` holds provider credentials, and it is the only credential source:
the providers plugin gives pi-ai an auth context without environment variables
or credential files. `FileCredentials.modify` holds a
cross-process file lock across the whole callback, including OAuth refresh, so
two processes never refresh the same token at once. Provider login flows stay in
a server native. Credentials never cross a Chord link.

A connected provider shows every model until the owner narrows it. The
providers plugin stores a narrowed provider's enabled model IDs in the
`enabled_models` table and marks each model `enabled` in `Providers.models`.
A list that covers the whole catalog is deleted, so the provider again shows
models it adds later. Signing out forgets the list. When a connected provider's
catalog drops a model, Alex prunes its ID, and a list pruned to nothing goes back
to every model. A provider with a connection error keeps its list, because its
catalog can be missing until it reconnects. The owner narrows a provider
under **Models** on its page in **Settings → Providers**. The pickers list
only enabled models, plus the current choice even when it is disabled, so
disabling a model never clears the default or changes a conversation's model.

## Owner access and HTTP security

Owner access means running tools on the host computer. Alex is not isolation
between untrusted users. It listens only on loopback, and remote access goes
through an external HTTPS proxy. Chord checks Host, Origin, Fetch Metadata, and
WebSocket admission against the allowed hosts.

Owner links carry the one-time token in the URL fragment, which browsers never
send to servers or put in `Referer`. The page clears the fragment before it posts
the token to `/owner`. The `owner-link` command proves that it can read the
private signing key through a loopback HMAC challenge, so the key never crosses
HTTP.

Chord 1.5.2 has no page-401 redirect handler. The app page is therefore a public
route that redirects anonymous browsers to `/signin` and checks the signed owner
session before it returns HTML. Data contracts and other routes deny by default.

Responses use a nonce-based CSP with `wasm-unsafe-eval` for the Highlights lexer
(JavaScript `unsafe-eval` stays disabled), so the service worker never caches HTML: each
navigation needs a fresh nonce and owner check.

## Tests

Backend tests live in `apps/backend/test/`, grouped by the behavior they cover
(`server`, `workers`, `chat`, `conversations`, `search`, `projects`,
`providers`, `resources`), with shared fixtures in `test/support/`. Most run the
real server and worker processes with pi-ai's faux provider, so a test covers a
path end to end and no other test repeats it. Plugin folders hold only plugin
code, so a worker fixture copies them as they are. It replaces only
`providers/registry.ts` with a faux provider, so every test runs the real
providers plugin on both hosts.

Web tests stay beside the module they test (`*.test.ts` under `apps/web/src/`),
because most of them are unit tests of one module.
