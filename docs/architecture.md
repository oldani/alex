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

Chord's watcher marks changed plugins but nothing applies them yet. Base-code
changes need a server restart, because the worker base is built once per server
start. [Hot reload](roadmap.md#hot-reload) is the next planned work.

## Shared state on the server

Host-lifetime `local` objects own the shared tables and natives. Owner-only
`remote` views expose them to browsers, through live queries for tables and
`self.follow` for native state.

Each browser's views use the principal key `owner:<device>`, not one shared
`owner` key. In Chord 1.5.2, `host.revoke` ends an object through the principal
that created it. With a shared key, signing out one phone would close every
browser's views.

The sidebar reads the `alex.catalog:conversations` table. Its live query holds
the newest 500 rows. `page` returns older rows, and `get` reads any row, which is
how the page tells a deleted conversation from a crashed one.

The page picks the conversation ID (UUIDv7) before it creates the conversation.
That lets the page open the conversation at once and hold `Chat` while the create
call runs. Repeating a create with the same request ID returns the existing row.
If the first send fails, Alex removes the row, the worker data, and any scratch
folder. Alex never deletes project folders.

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

## Conversation file snapshots

The `files` worker plugin snapshots each model tool round into a separate bare
repository under `snapshots/`, sharing project objects through alternates. Its
per-conversation index lives beside the worker database. Snapshot commands never
write the project index, config, refs, or objects. Files are attributed from git
trees, including bash and nested codemode writes; moving HEAD alone does not
count as authoring. Recorded steps retain start/end tree refs and a common turn
key. Once counted, a file’s conversation changes include later disk edits.
Untracked files over 2 MiB are excluded. Owner-only `ConversationFiles` exposes
bounded listings, reads, and conversation/turn/step diffs. Reads reject traversal,
`.git`, and symlinks outside the conversation folder; contents over 1 MiB are
not loaded. Historical diffs use stored trees, never disk. While a browser holds
the view, the execution environment watches the folder and git HEAD/index;
debounced display snapshots refresh counted files without attributing idle edits.
Watcher failures fall back to five-second refreshes. Periodic maintenance removes deleted
conversations’ refs and prunes only objects older than an hour.

The files native opens immediately, publishing the extension before the first
model request; repository discovery runs on its internal promise queue. This
avoids a fast first tool round racing native activation. It reads the live
harness registry for file environments without depending on `HarnessHost`
readiness, so opening the harness cannot delay publication of the tracking hooks.

## File review surfaces

Transcript edit patches and written files load Pierre renderers only when
expanded. Completed tool rounds get expandable step diffs; completed turns get
file links with net counts from their immutable snapshot pair. The files view
is held for the open conversation, so its snapshots stay live. Pierre uses a
two-worker highlighter pool, wrapped unified diffs, and light/dark themes; its
code is split out of the initial application bundle. ESM workers split Shiki
grammars into lazy chunks. The service worker caches scripts on demand rather
than precaching every grammar at startup.

`/c/<id>/files` keeps chat mounted beneath a full-page phone view and beside a
resizable desktop panel. The panel switches between conversation/turn changes,
a searchable Pierre tree, and whole-file/diff views. Tablet widths close the
sidebar to leave room for both panes. Direct file URLs pass through the same
owner-gated HTML route, even when the filename has an extension. A snapshot
revision invalidates contents even when an edit leaves its line counts unchanged.
Batch diffs include metadata for every path so turn counts remain exact beyond
the content batch limit.

## Message delivery

A new conversation needs an explicit model and thinking level (or saved defaults).
Alex never picks a model on its own or substitutes one when a choice is unavailable.

The browser outbox shows a message before the server accepts it, then sends
messages in order with UUIDv7 request IDs. The request ID makes `Chat.send`
idempotent, so a retry after a dropped connection never sends twice. A refusal,
or six failed tries, returns the text to the composer.

Drafts live in the worker as version 2 of `alex.draft`, with text and up to 100
review comments, so a draft follows the owner between devices. Line/range
comments preserve the quoted side and mark changed quotes as outdated. Adds,
edits, and deletes are optimistic; text-only draft saves preserve comments.
The composer sends formatted review comments through the normal outbox,
including steer/follow-up while busy. Each outgoing message captures the raw
text and comment IDs it used. Acceptance clears matching draft text and only
those IDs; later comments survive. Pending messages hide their chips immediately,
and refusal restores the raw text without duplicating comments.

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

Responses use a nonce-based CSP, so the service worker never caches HTML: each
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
