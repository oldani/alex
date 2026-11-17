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

Each worker has its own Chord store and one Durable store, opened with
`StoreStorage.open(store, "alex.durable", ctx)` beside Chord's records. The
store holds the conversation's branches: Durable conversations listed in the
store-wide `alex.branches` doc, with the current branch where the next message
goes. Conversation 1 is the original branch, and an absent doc is conversation 1
alone. Code that means the branch that runs reads `currentConversation()` at
each use; plugins can't import `ROOT_CONVERSATION_ID` (a Biome rule). The
conversation-wide metadata (title, model, thinking, settled) lives on
conversation 1's `alex.conversation` doc, read and written through
`conversationMeta`, `metaDraft`, and `observeMeta`.

Two contracts serve the page. `Chat` is conversation-wide: the metadata, the
draft, the branches, usage over every branch (Durable's `usage()` total), and
the methods that send, stop, and configure the current branch. `Transcript`
is one branch: its live view, its context size, and its history in pages. The
page holds the current branch's `Transcript` and keeps showing the previous one
until the new one has its first view, so each branch's transcript cache stays
its own. The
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

## Branches

The owner can return to an earlier point of a conversation and continue from
there, with pi's rules (`plugins/chat/branches.ts`, ported from p2's tree).

- **Picks.** Picking one of the owner's messages continues just before it and
  returns its text for the composer. Picking an answer (a turn's final
  assistant message: text and no tool call) continues after it. The tree shows
  only these messages, one line each, from every listed branch.
- **One commit changes branches.** A pick reuses a listed branch that already
  ends at the point, the current one first; otherwise it forks the branch that
  stores the point (`tx.forkConversation`), or creates a new conversation
  before the first message. Leaving a branch with no messages of its own drops
  it from `alex.branches`; its Durable record stays, unlisted. Membership,
  reuse, the busy check, the drop, the fork, the model, and the switch are
  decided and written in one commit; only the picked entry and the one before
  it, which never change, are read first.
- **Refused while running.** Every switch fails with `conversation_busy`
  ("Stop the conversation first") while the current branch has a run or queued
  input, so status, stop, and unread only ever need the current branch. Sends,
  continues, and configure check the current branch inside their own commit
  and go around again if a switch committed first, so nothing is admitted to a
  branch left behind. A request ID is one request across branches: a retry
  after a switch answers the submission admitted before it.
- **Labels** are written once, when a branch is added: the picked message's
  first 200 characters on one line. Conversation 1's label is null and shows
  the title. There is no rename.
- **Conversation-wide metadata** stays on conversation 1. A fork's copy of
  `alex.conversation` is never read, and a commit that forks never writes it.
  Each switch applies the current model and thinking to the target branch's
  `pi.agent`, plus the `cwd` for a created branch.
- **Search** indexes each branch's own entries with the branch's ID, so a hit
  names the branch to open. **Cost** is Durable's `usage()` total over every
  branch; the context size is the current branch's.
- Files never branch: every branch shares the conversation folder.

In the page, every action is an icon with an `aria-label` and a tooltip:

- **Edit** (pencil) on each of the owner's committed messages, shown on hover
  and keyboard focus and always on touch screens. **Branch from here**
  (`GitBranchPlus`, apart from the composer's git `GitBranch`) sits beside
  Copy on each final answer that something follows. Both pick that message;
  the server refuses while a run goes on, and the page shows its reason.
- **`/tree`** is a built-in command, listed first in the composer's `/` menu
  while a conversation exists, and runs in the page instead of being sent. The
  command palette's "Branch tree" and the header's **Branches** button
  (`ListTree`, with a count from two branches on) open the same picker.
- **The tree picker** loads the tree each time it opens: a popover over the
  composer on a desktop (at most 60% of the window), a bottom sheet on a
  phone. The tree keeps focus with `aria-activedescendant`; the selection
  starts at the current position, ↑↓ move a row, ←→ jump between branch
  points and branch starts, Home and End go to the ends, Enter or a click
  picks, and Escape closes. Focus returns to the composer. A refused pick
  shows its reason inside the picker, which stays open. Indentation grows only
  where a message has two or more continuations, and each branch's label shows
  where it starts.
- **The Cancel bar** ("Branched from ‹label›" with ✕) follows a pick that
  changed the branch. ✕ switches back and leaves the composer alone. Picks in
  a row without sending keep it pointing at the last branch that survives,
  since each empty branch left is dropped. The bar goes once a message is sent
  or the branch changes. It lives in the page's history entry
  (`branch-bar.ts`) with the page load's ID, so Back and forward keep it and a
  reload or another device shows none.
- **Switching** keeps the previous branch's transcript shown until the new
  one's first view. A slow switch says so, and a failed one says the messages
  shown are the previous branch's and offers **Try again**.
- A search hit in another branch switches to it before the page scrolls to the
  message.

## Files and changes

The `files` worker plugin shows the conversation folder and its git state with
plain, read-only git, like a source control view. Nothing is attributed to a
conversation or snapshotted: what the folder shows is what git shows. Git runs
on the host through `runGit` with `GIT_OPTIONAL_LOCKS=0`, so Alex never writes
the project's `.git`.

- Everything is scoped to the conversation folder. Paths are relative to it,
  the status and the log are limited to it, and a commit lists only the files it
  changed below it.
- **Uncommitted** is the working tree against `HEAD`, staged and unstaged
  together, untracked files included, without rename detection. Committed work
  leaves it.
- **Commits** are the branch's commits that touch the folder, newest first. A
  commit's diff is its first parent (nothing, for a root commit) against it.
- The status refreshes when the worker goes live, after every tool round (so
  the Changes badge follows the agent), and while a panel is open, on folder
  changes (any folder, git or not) and git `HEAD` and index changes, debounced
  by 500 ms. Watcher failures fall back to five-second refreshes. Every refresh
  raises `revision`, which starts from the clock so a restarted worker never
  repeats one; open views load again for each new revision.
- Reading a file that is gone answers `missing`, not an error.
- Limits: 1,000 changes per list; contents over 1 MiB are not loaded.
- Reads reject traversal, `.git`, and symlinks that leave the folder.

Owner-only `ConversationFiles` exposes the status, listings, reads, diffs, the
log, and commits. Its `watch` param says whether the holder keeps the folder
watched. Earlier versions kept per-conversation snapshots; their
`snapshots.git` and table rows are no longer read (see
[storage](storage.md)).

## File views

`edit` and `write` tool cards render their patch or file with Pierre, loaded
only when expanded. Pierre uses a two-worker highlighter pool, wrapped unified
diffs, and light/dark Pierre themes. Files, diffs, and worker pools explicitly
select the Highlights backend. Codemode scripts lazily load `@pierre/highlights`
and keep an isolated live tokenizer per mounted script, incrementally updating
streamed code and disposing it on unmount. Compact codemode cards show a script,
recent calls, and output preview; their header opens the full details without an
extra expansion prompt in the preview. Both surfaces use Pierre light/dark
palettes. Shiki remains a transitive Pierre dependency, not an app highlighter.
Pierre is split out of the initial bundle; ESM workers keep unused backends lazy.
The service worker caches scripts on demand instead of precaching every backend.

The conversation header has two buttons, **Files** and **Changes** (with the
uncommitted count). Each opens its view in a panel that keeps chat mounted
beneath a full-page phone view and beside a resizable desktop panel, or closes
it when that view is already open. Views show one file at a time: the folder's
tree and a file, or Changes (branch, uncommitted tree, paged commits), a commit
(message and file tree), and a file's diff in either.

- **Where the panel is lives in the history entry, not the URL.** The address
  stays `/c/<id>`; opening a view pushes an entry whose state names it
  (`features/files/panel.ts`), so Back and forward step through views and a
  reload restores the entry's view. Going up a level pops when the entry came
  from there and replaces it otherwise.
- **Nothing waits that already answered.** One `ConversationFiles` hold,
  provided from the layout, serves the header and the panel; the panel adds a
  watching hold. Answers are kept in one page-wide cache
  (`features/files/files-cache.ts`), bounded by total size. Each query names
  the folder revision it is for (commits use a fixed one), and each entry
  remembers the revision it last tried, so a new revision always loads again,
  whatever order effects run in. Revisits show at once, a tap prefetches what it
  opens, the latest request wins, and a refresh shows the old answer until the
  new one arrives. A failed refresh keeps the old answer under a **Couldn't
  refresh** bar with **Try again**. Commits load in fixed pages of 50.
  Skeletons only appear after 250 ms.
- **Views keep their state.** Opening a file stacks it over its list, which
  stays mounted, hidden and inert, so Back keeps open folders, search, and
  scroll. Open folders are also kept per tree in `sessionStorage`, so closing
  the panel or reloading keeps them. A refresh never collapses a tree.
- **Code is ready before a tap.** The panel's chunk, which holds every view and
  one Pierre highlighter pool, preloads when the header mounts.

Changed files show as a Pierre tree with git marks, folders open and empty
folder chains flattened. Tablet widths close the sidebar to leave room for both
panes.

## Message delivery

Each assistant text block has an icon-only Copy action in its footer. It copies
the raw Markdown (including code fences), not the rendered HTML, and briefly
shows a check icon on success. The action is disabled while the text block is empty.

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
Each branch sends only its own entries (after its fork point), tagged with its
branch. Entry IDs interleave across branches, so a pass keeps the cursor where
it started until its last batch. The index holds user and assistant text only, not tool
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
