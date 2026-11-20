# Architecture

Alex runs a coding agent on the owner's computer and serves a web UI for it.
Each conversation runs in its own worker process, apart from the shared server
state. Reading the sidebar or searching therefore never starts an agent.

The backend runs TypeScript source on Node.js >=22.19.0. Vite builds the web
app with React, Tailwind, and shadcn. Chord v2 and the pi packages are pinned
to 1.5.2.

## Each conversation gets a worker

```text
browser ── /chord ──▶ server host            server/store.sqlite, auth.json
                        └─ IPC ──▶ worker    workers/conversation/<id>/store.sqlite
```

The browser is a Chord client host without an address. It connects to the
server over one WebSocket at `/chord`, authenticated by a cookie. The server
routes conversation contracts over IPC to one worker per conversation.
`apps/backend/src/server.ts` wires `createHttp`, `createPlugins`, and
`createHost` directly. `apps/backend/src/hosts/identities.ts` defines the host
kinds and principals.

## Features are plugins

Each feature is a plugin in `apps/backend/plugins/<feature>/`. A plugin has a
`server.ts` facet, a `worker.ts` facet, or both, and defines its contracts in
`contract.ts`. Chord builds each facet with esbuild against shared host
packages, so plugins are not npm workspaces.

Plugins import the versioned API `@alex/app/v1`. Its `/node`, `/server`, and
`/worker` subpaths hold Node-only code. `packages/app/v1` is a symlink to
`apps/backend/src/app/v1`, because package exports can't point outside the
package with `../`.

Host code, scripts, and tests use the subpath imports `#src/*`, `#plugins/*`,
and `#support/*` instead of `../` paths. A Biome rule rejects `#` imports in
plugins.

## Alex updates itself

The owner uses one running Alex to build Alex. A fresh checkout starts with
`npm run build && npm start`. After that the loop is: edit, test, let the agent
call `apply_changes`. Open pages reload onto a new web build by themselves.
There is no separate dev server.

### The supervisor

`npm start` runs the server under `apps/backend/scripts/supervisor.ts`, which
imports only `node:` modules so that it never needs a reload itself. The
supervisor forks `src/server.ts` and talks to it over the IPC channel:

- The server sends `{ type: "ready" }` once it listens. A server that exits
  before then stops the supervisor with exit code 1. One that exits later ends
  the supervisor with its exit code.
- The server sends `{ type: "restart", resume }` to be replaced. The supervisor
  sends `SIGTERM`, then `SIGKILL` after 10 seconds, and forks a new server with
  `ALEX_RESTARTED=1` and `ALEX_RESUME` set to the JSON list `resume`.
  A restarted server prints no new owner link.

`resume` lists the conversations whose workers were starting or running.
Durable keeps every run, so the new server only has to start those workers
again: it holds the worker-served `ConversationWorker` contract once for each,
then releases it. A worker stays alive while Durable has work, and its runs
continue from where they stopped.

### Applying changes

The updates coordinator, `src/hosts/updates.ts`, applies every change in the
checkout at once. It is base code, contributed under the `Updates` registry,
so that reloading a plugin can't replace the code that runs the rollout. Calls
to `apply` run one at a time; a second call waits, then applies what is left.

It finds the changes from three sources:

- **Plugins.** Chord's `dirty` and `install` marks, plus additions and removals
  counted against the plugins the hosts run, not against Chord's last
  discovery. A refused apply therefore leaves an added or deleted plugin for
  the next one. The coordinator builds these plugins first, which changes
  nothing that runs.
- **Base code.** Chord's `base` mark. Base code is `apps/backend/src/`, the
  root and backend `package.json` files, the lockfile, and every file the
  worker base bundle read.
- **Web.** One hash over the paths and bytes of the web build's inputs: the
  web app's `src/`, `public/`, `index.html`, config and package files, the
  lockfile, `src/app/v1`, and every plugin's `contract.ts`. Additions and
  deletions change it too. The server takes the first hash when it starts,
  because `npm run build && npm start` serves a build of the checkout as it is.

Then it applies them in order. Every refusal comes before the first step that
changes what runs, so a refused apply leaves Alex as it was and is safe to
retry:

1. Nothing changed: `current`, with the server's start time.
2. Base code changed without a supervisor: `refused` with
   `check: "supervisor"`.
3. A plugin failed to build: `refused` with `check: "plugins"` and each failed
   plugin's errors.
4. `npm run typecheck`. A failure is `refused` with `check: "typecheck"` and
   the last 8 KiB of output.
5. If the web changed, `vite build --outDir` into a temporary folder that
   nothing serves. A failure, or a build without `index.html`, is `refused`
   with `check: "web"`.
6. The new web build goes live. Its hashed assets are copied into
   `dist/assets` first, then its other files, and `index.html` last, each
   through a rename, so a request never sees a page whose assets are missing.
   Assets that no build wrote for seven days are deleted; until then, tabs
   that stay open can still load their lazy chunks.
7. If base code changed, the coordinator asks the supervisor for a restart
   with the conversations whose workers are starting or running, and answers
   `applied` with `restartRequested: true`. The new server loads every plugin
   from disk.
8. Otherwise, changed plugins roll out to the server, then to every running
   worker. A plugin a host failed to load is `failed` with that host's error
   and keeps its old code. Chord keeps a failed plugin dirty.

A plain `npm run build` empties `dist/`, including the assets that open tabs
may still need.

### Pages reload onto a new build

A web build is named by the entry script its `index.html` loads, such as
`/assets/index-Ab12.js`, whose name carries the build's hash. The coordinator
reads it from the served `index.html` when it starts and after each publish,
and the `developer` plugin serves it to owners as `Developer.webBuild`. The
page names its own build by the module script in its document.

When the two differ, `lib/page-update.ts` reloads the page, whatever it holds.
Runs live in the workers, and drafts are saved on the server, so a reload loses
at most the last half-second of typing, a new conversation's unsent text, and
what is only on screen, such as the scroll position or an open dialog. The
page reloads as soon as it learns of the new build. A page in the background,
such as an installed app on a phone, learns of it when it reconnects. Each tab reloads at most once per build, which
keeps a stale page from reloading in a loop.

A new build that crashes at startup reaches every open page. The owner
accepted that risk: the agent tests before it applies.

Reloading the providers plugin, or a restart, ends a sign-in in progress with
"Sign-in was cancelled because Alex updated. Start it again."

### The agent applies changes

Saving a file applies nothing, because a watcher can't tell when an edit that
spans several files is finished. Instead, the `developer` plugin's worker facet
gives the agent the `apply_changes` tool and the `alex_development` prompt
section, which tells it to call the tool once a change is done and tested.
Only a conversation whose folder is the checkout, or inside it, gets either
one; every other conversation sees nothing about Alex updating itself. The
server puts the checkout in each worker's start data (`WorkerInit.checkout`),
because the worker base runs from a bundle under `<ALEX_HOME>/cache/`. A
conversation's folder never changes, so the worker decides once, when it
starts.

`apply_changes` calls `Developer.apply` on the server, and so
`Updates.apply`. The tool answers one line per part: whether the web app was
rebuilt, each plugin's outcome with its
errors indented, and whether a restart was requested. It says "restart
requested", not "restarted": only the new server knows that it started.

The tool is `replay: "safe"`. A restart can cut the call off before its
result is stored, so Durable runs it again on the new server, which finds
nothing changed and answers that Alex is up to date, with the new server's
start time. The conversation then continues on its own, because the new
server wakes its worker.

Applying ships every change in the checkout, another conversation's
unfinished edit included. Known limits:

- A change to `scripts/supervisor.ts` itself applies only when the owner runs
  `npm start` again.
- A dependency change needs `npm install` before apply.
- Changes made while Alex was stopped apply only after `npm run build`, then
  `npm start`.
- Reloading the `developer` plugin's server facet can cut off the answer of
  the call that applies it, after Chord's five-second drain. The rollout still
  finishes, and calling `apply_changes` again tells the agent where it stands.
- A restart stops every running conversation for a few seconds. Each resumes
  from where Durable left it. Tools that aren't replay safe report
  `interrupted`, as after a crash.

## The server owns shared state

Host-lifetime `local` objects own the shared tables and natives. Owner-only
`remote` views expose them to browsers, through live queries for tables and
`self.follow` for native state.

Each browser's views use the principal key `owner:<device>`. A single shared
`owner` key would not work, because in Chord 1.5.2 `host.revoke` ends every
object that a principal created. Signing out one phone would close the views
of every browser.

**Settings → General** sets how the harness runs tools, how it queues steering
and follow-up messages, and whether it compacts automatically with Durable's
thresholds. Workers read the settings at each turn.

The sidebar header uses the app icon at `/icon-192.png`; the same image is the browser favicon and Apple touch icon. The sidebar's live query on `alex.catalog:conversations` holds the newest 500 rows. `page` returns older rows. `get` reads any row, which is how the page
tells a deleted conversation from a crashed one.

**Delete all settled…** appears above the conversations in the expanded
**Settled** section and asks for confirmation.
The server scans the whole catalog, not just the live list or the current
project filter, and skips rows that are no longer settled. Settling requires an
idle conversation and a send reopens it, so a settled row is never working.
Deletion removes conversation data and search hits, including any
conversation-owned scratch folder, but leaves project folders untouched. A
failure doesn't stop the batch; the call reports it at the end. The catalog's
start removes `workers/conversation/<id>` and `scratch/<id>` folders whose row
is gone, which covers a deletion that failed after removing the row.

The page picks the conversation ID, a UUIDv7, before it creates the
conversation. The page can then open the conversation and hold `Chat` while the
create call runs. A repeated create with the same request ID returns the
existing row. If the first send fails, Alex removes the row, the worker data,
and any scratch folder.

Deleting a conversation leaves its worktree: only the owner removes one, in
**Settings → Worktrees**.

Alex never deletes a project folder. Removing a project deletes only its row.
Its conversations keep the `cwd` they started with, and the sidebar labels them
"Project removed".

## Workers own conversations

Each worker has one Chord store and one Durable store, opened with
`StoreStorage.open(store, "alex.durable", ctx)`. The Durable store holds the
conversation's branches, which are the Durable conversations listed in the
`alex.branches` doc. One of them is the current branch, where the next message
goes. Conversation 1 is the original branch, and an absent doc means
conversation 1 alone.

Code that means "the branch that runs" calls `currentConversation()` at each
use. A Biome rule stops plugins from importing `ROOT_CONVERSATION_ID`. The
metadata that belongs to the whole conversation (title, model, thinking level,
and settled state) lives on conversation 1's `alex.conversation` doc. Read and
write it through `conversationMeta`, `metaDraft`, and `observeMeta`.

Two contracts serve the page:

- `Chat` covers the whole conversation: metadata, draft, branches, and usage
  over every branch. Its send, stop, and configure methods act on the current
  branch.
- `Transcript` covers one branch: its live view, its context size, and its
  history in pages. When the page switches branches, it keeps showing the
  previous transcript until the new one sends its first view.

The worker starts in a fixed order. It waits for the providers plugin to
contribute `HarnessConfig`, which holds the provider catalog, the credentials,
and the harness settings. If none arrives within Chord's 60-second ready
timeout, the worker fails to start. The worker then opens Durable paused, and
it resumes Durable only after every plugin facet loads. Without that order,
replay could start before the tools and providers it needs exist.

Workers read `HarnessConfig` and `Extensions` at each use, so a settings change
applies on the next turn without a restart. A send reports an unknown model
separately from a provider that isn't signed in.

Workers report catalog and status changes to the server. The server takes the
conversation ID and generation from the worker's principal and ignores reports
from older generations. A slow report from a replaced worker therefore can't
overwrite newer state.

A worker stops after five minutes without holds, calls, or Durable tasks. When
a worker crashes, Alex restarts it for its holders up to five times in 60
seconds. After that, the page shows **Retry**.

## Branches let the owner go back

The owner can return to an earlier point of a conversation and continue from
there. `plugins/chat/branches.ts` follows pi's `/tree` rules and is ported from
p2.

- **Picks.** Picking one of the owner's messages continues just before it and
  puts its text back in the composer. Picking an answer continues after it. An
  answer is a turn's final assistant message, with text and no tool call. The
  tree shows only these two kinds of message.
- **One commit per switch.** A pick reuses a listed branch that already ends at
  the point, trying the current branch first. Otherwise it forks the branch that
  stores the point with `tx.forkConversation`. Before the first message, it
  creates a new conversation instead. Leaving a branch that has no messages of
  its own removes that branch from `alex.branches`. The busy check, the model,
  and the switch commit together with all of this.
- **No switch while running.** A switch fails with `conversation_busy` while
  the current branch has a run or queued input. Status, stop, and unread
  therefore only ever concern the current branch. Sends and configure check the
  current branch inside their own commit, and they try again if a switch
  committed first. A request ID identifies one request across all branches.
- **Labels.** Alex writes a branch's label once, from the first 200 characters
  of the picked message. Conversation 1 has no label and shows the title.
- **Metadata.** Alex never reads a fork's copy of `alex.conversation`. Each
  switch applies the current model and thinking level to the target branch's
  `pi.agent`. A created branch also gets the `cwd`.
- **Search, cost, and files.** Search tags each entry with its branch. Cost
  adds up every branch, and the context size is the current branch's. Files
  never branch, because every branch shares the conversation folder.

In the page, **Edit** on an owner message and **Branch from here** on an answer
pick that message. The `/tree` command, the command palette, and the header's
**Branches** button open the tree picker. The picker is a popover on a desktop
and a bottom sheet on a phone, and it works fully from the keyboard. To go
back, the owner picks the previous branch's last answer. A search result in
another branch switches to that branch first.

## Worktrees give a conversation its own checkout

When the owner starts a conversation in a git project, the new-conversation
page offers **Project folder**, the default, or **New worktree**. A worktree
lets several agents work on one repository at once without touching each
other's files or the owner's checkout. Folder projects and conversations
without a project never get one. The choice lives in the draft's URL
(`?worktree=1`), and the base and git branch name in the page.

- **One per conversation.** The `worktrees` plugin's `alex.worktree-data`
  table is keyed by the conversation's ID. `Conversations.create` with a
  `worktree` makes a new git branch with
  `git worktree add --no-track -b <branch> <path> <base commit>`, so a branch
  based on `origin/main` never pushes to `main`. The default name is
  `alex/<short>`, 8 hex characters from the end of the conversation's ID. The
  folder is `<ALEX_HOME>/worktrees/<id>/<repo name>`, and a project in a
  subfolder of its repository works in the same subfolder of the worktree. A
  conversation's `cwd` never changes, so it never moves into or out of one.
- **Writes to `.git`.** Alex writes to a project's `.git` only for worktrees:
  `git worktree add/remove/prune`, and `git branch -D` when the owner asks.
- **Creating.** `WorktreeData.create` is idempotent by ID: a ready row with the
  same git branch answers itself, with `created: false`. Mutations and
  admissions of one ID run one at a time. A row is `creating` until git
  finishes. If `git worktree add` fails, the same call removes what it made;
  the git branch goes only if it didn't exist when the call began.
- **Rollback needs proof.** `Conversations.create` rolls back only a worktree
  its own call created, and only when the start provably admitted nothing:
  it failed before the send, or the send refused with `model_unavailable`.
  Any later failure is ambiguous (a status report can fail after the input
  committed), so the worktree stays, shown in Settings as **Conversation
  deleted**. `rollback` itself removes only a checkout exactly as git made
  it: on its git branch, at its base, with no changes or ignored files.
- **Crash recovery.** At start, only a `creating` row whose folder isn't there
  proves git made nothing: git's metadata is pruned and the row goes. Any
  other `creating` row becomes `ready` and shows in Settings. Startup never
  deletes a git branch, since its existence doesn't prove Alex made it, and
  removes the `<id>` folder only when it is empty.
- **Admission.** The `worktrees` worker facet contributes an input gate. Each
  send or continue asks the server to `admit` it, which refuses with
  `worktree_removed` once the worktree is removed or its folder is gone, so a
  page that still holds the conversation can't send to it. An admission holds
  a lease until the input committed and the worker reported its status; a
  lease a crashed worker never ended lapses after 60 seconds. Removal runs on
  the same per-ID chain and refuses while the conversation works or a lease is
  held, checked again after git's reads. A run that Durable resumes after a
  restart starts without admission.
- **Removal only from Settings.** Deleting a conversation, also through
  **Delete all settled…**, leaves its worktree; Settings then shows
  **Conversation deleted**. **Settings → Worktrees** lists each worktree.
  **Remove…** reads its status when the dialog opens: uncommitted changes,
  ignored files and folders (such as `.env` or `node_modules/`, which removal
  deletes too), the commits no other branch or remote ref holds, and the git
  branch the checkout is on. A checkout on another git branch or a detached
  HEAD can't be removed (`worktree_moved`) until it is back on its own,
  because its commits wouldn't be counted. Removal is refused while the
  conversation works (`worktree_busy`). It keeps the git branch unless the
  owner checks **Also delete branch**, which starts checked only without
  unique commits. The server counts again and refuses more changes, ignored
  files, or commits than the owner confirmed (`worktree_changed`), and the
  dialog asks again with the new numbers. Once the checkout is gone, the row
  becomes `removed`, before the optional git branch cleanup: if git refuses
  to delete the branch, such as when it's checked out elsewhere, the removal
  still succeeds and says the branch was kept. A removed row stays, so the
  conversation shows **Worktree removed** (or **Worktree folder not found**
  for a folder deleted by hand) and can't send.
- **Branches share it.** Every `/tree` branch of the conversation works in
  the same worktree on the same git branch. Picking an earlier point doesn't
  revert files. In UI text next to a worktree, "branch" means the git branch.
- **The agent knows.** The `worktrees` worker facet adds a `worktree` prompt
  section, decided once from the `cwd`. It names the worktree, its git
  branch, and the main checkout, and says the worktree started without
  untracked files such as `node_modules` or `.env`. Context files above the
  worktree come from the main repository's ancestors (see
  [configuration](configuration.md#resource-locations)).
- **No `apply_changes`.** A worktree of Alex's own checkout isn't inside the
  checkout, so it doesn't get `apply_changes`. That is correct: applying ships
  the main checkout, not the worktree.

## Files and changes come from plain git

The `files` worker plugin shows the conversation folder and its git state, the
way a source control view does. It runs read-only git through `runGit` with
`GIT_OPTIONAL_LOCKS=0`, so it never writes to the project's `.git`. Only the
`worktrees` plugin writes there (see
[Worktrees](#worktrees-give-a-conversation-its-own-checkout)). Alex
doesn't attribute changes to a conversation and doesn't take snapshots. The
panel shows what git shows.

- The paths, the status, and the log are limited to the conversation folder.
- **Uncommitted** compares the working tree with `HEAD`. It includes staged,
  unstaged, and untracked files, without rename detection.
- **Commits** lists the branch's commits that touch the folder. A commit's
  diff compares it with its first parent.
- The status refreshes when the worker starts, after every tool round, and
  while a panel watches the folder. A watching panel refreshes on folder,
  `HEAD`, and index changes, debounced by 500 ms. If the watcher fails, the
  plugin polls every five seconds instead.
- Each refresh raises `revision`, which starts from the clock so that a
  restarted worker never repeats a revision.
- A list holds at most 1,000 changes, and the plugin doesn't load files over
  1 MiB. Reads reject traversal, `.git`, and symlinks that leave the folder. A
  missing file reads as `missing`, not as an error.

Owner-only `ConversationFiles` exposes the status, listings, reads, diffs, the
log, and commits. Its `watch` param says whether the holder keeps the folder
watched.

The header has two buttons, **Files** and **Changes**. **Changes** shows the
number of uncommitted files. Either button opens a panel beside the chat on a
desktop, or a full-screen page on a phone. The panel shows one file at a time.

The panel's view lives in the history entry's state, not in the URL
(`apps/web/src/lib/panel.ts`). Back and forward step through views.
One page-wide cache in `apps/web/src/features/files/files-cache.ts` serves
every view and keys each answer by revision. A revisited view shows at once,
and the latest request wins. If a refresh fails, the panel keeps the old answer
under **Couldn't refresh**. Lists stay mounted under an open file, so Back
keeps open folders and the scroll position.

Tool cards, file views, and codemode scripts render code with Pierre, using
the Highlights backend and light and dark themes. Pierre loads lazily, outside
the initial bundle.

## Artifacts are snapshots in the worker

The agent writes HTML pages for the owner to look at or use through five
tools: `artifact_write`, `artifact_edit`, `artifact_read`, `artifact_list`, and
`artifact_delete`. The model can call each tool directly, and scripts can call
them as `tools.artifact_write(...)`. The `artifacts` worker plugin keeps the pages in
the worker's store, so they belong to the conversation and go when it is
deleted. Nothing is written to the project folder.

- New artifacts are HTML only. Markdown artifacts written before that still
  read, list, and delete, but writes and edits to them are refused, and their
  cards render them with the app's `Markdown` component.
- Each version is a snapshot, written once. A `path` copies an `.html` file's
  current text from the conversation folder, with the files plugin's path checks; later
  changes to the file don't reach the artifact.
- A write without an ID makes one from the title, a lowercase slug, adding
  `-2`, `-3`, and so on when the slug is taken. A write with an ID adds its next
  version. An edit applies exact replacements to the latest
  version: each `old` must occur exactly once, or nothing is written.
- A version holds at most 2 MiB of UTF-8 (`artifact_too_large`).
- Each version records the Durable task that wrote it, which a recovered task
  keeps. A write or edit first looks for its task's version and answers it
  without reading its inputs again, since a copied file may be gone by then, so
  the tools are replay safe. The model's call ID isn't the identity: another task
  may reuse it, and writes its own version.
- Write and edit append through one step that adds the version row and
  advances the artifact, in the transaction that checks the task's version
  again.
- Delete only marks the artifact deleted and keeps its versions. Writing to the
  ID again brings it back.
- Every tool but `artifact_list` answers `{ id, kind, title, version }` as
  structured output,
  for codemode scripts, and as `details.artifact`, for the transcript's cards.
  Codemode keeps no nested results. A nested call's version also records the
  task that made the call, so the plugin's `afterTool` hook finds the script's
  own writes and adds each one's `details` to the codemode call's list of
  calls.

Owner-only `ConversationArtifacts` lists the artifacts and reads any version.

`GET /artifact-frame?conversation=<id>&id=<artifact>&version=<n>` serves one
version of an HTML artifact for a frame. It needs the owner's session and isn't
a page route, so another site can't navigate to it with the cookie. Reading
starts the conversation's worker if it is idle. Markdown, unknown IDs, and
conversations without a catalog row answer 404. Any other failure, such as a
worker that can't start, is logged and answers 503 with a **Try again** page
inside the frame.

- The answer's CSP sandboxes the page with `allow-scripts`, `allow-forms`, and
  `allow-modals`, so it runs with an opaque origin: it can't read the owner's
  cookie, call `/chord`, or touch the app's DOM. It has no `unsafe-eval`,
  popups, or frames. `allow-forms` lets a prototype's form fire `submit` for
  its own handler; `form-action 'none'` keeps a submission from going anywhere.
  `frame-ancestors 'self'` lets only the app frame it, and the app's own CSP
  adds `frame-src 'self'`.
- A page may load https resources such as CDN libraries, and `fetch` https
  URLs. The opaque origin keeps it from the owner's cookie and the app, but it
  isn't a network boundary: a page can send requests to https services on the
  owner's machine or network.
- One script runs before the page's own. It posts the content height, and an
  Escape the page didn't handle itself, to the parent as
  `{ channel: "alex-artifact", type }`.

In the transcript, each direct write or edit shows a card for the version it
wrote. Codemode shows the same cards below the script. Old `artifact` calls
appear as ordinary tool calls, without a preview. Cards keep showing the
version they were created with. An HTML card holds a
sandboxed frame that follows the page's height from 120 px to
70% of the viewport. The page accepts a frame message only when its source is
that frame's window. A card loads its frame once it comes within one viewport
of the visible area, and keeps it from then on, so a page keeps what the owner
did in it while it scrolls out of view. A deleted
artifact's cards say **Artifact deleted**.

Each card can open its version beside the chat, full screen, or in a new tab,
which opens the frame route itself. The side panel is the files panel's shell
(`apps/web/src/components/side-panel.tsx`): a full page on phones, and a
resizable panel from `md` up, whose width is kept under
`alex.artifacts.width`. Its top bar has the title, a version select, **Full
screen**, **New tab**, and close. The open artifact and version live in the
history entry's state, as the files views do, so the address stays `/c/<id>`.
An artifact without a pinned version shows the latest. **Full screen** covers
the chat and the sidebar in the same history entry. It is the same panel
element restyled as a modal dialog, so the frame isn't reloaded and keeps its
page's state: a dialog primitive would move it into a portal, which reloads a
frame. While full, everything outside is `inert`, and focus returns to where it
was on exit. Escape, the button, or an Escape the frame relays returns to the
panel, and Escape never reaches the shortcut that stops the run. The header's **Artifacts** button, shown once the
conversation has one, opens the list of artifacts, newest first.

## Messages are never lost or sent twice

The conversation view applies Tailwind’s `text-lg` (18px) to user messages
and assistant replies at every screen width. Shared chat primitives keep
their default text sizes. Tool rows use 16px text, with 14px tool details
and plain code output. The composer draft uses 18px text, including its
file-reference highlight layer. Conversation titles, file tree entries,
and side panel titles use 16px text. Settings rows, the conversation header,
and command and project pickers use 16px labels; settings descriptions
and footnotes use 14px. App-owned Lucide icons use Tailwind `size-*` classes at their call sites.
Standard icons use `size-4.5` (18px); compact controls keep smaller icons.

A new conversation needs an explicit model and thinking level, or saved
defaults. Alex never picks a model on its own or substitutes one. Each model
remembers its last thinking level in the `thinkingByModel` setting.
**Cmd+Shift+M** on Mac (**Ctrl+Shift+M** elsewhere) and the command palette's
**Choose model and thinking** open the composer's model picker without changing
the selection. Up/down chooses a model, left/right adjusts its thinking level,
Enter applies both, and Escape discards the draft model and thinking changes.
Reopening starts from the saved selection. The current model starts at the
conversation's thinking level; other models start at their remembered levels.
There is no separate global shortcut for cycling thinking, avoiding browser
and password-manager shortcut conflicts. The shortcut opens the same picker
as the composer's model button, including its search and keyboard controls.

The browser outbox shows a message at once. It then sends messages in order,
each with a UUIDv7 request ID that makes `Chat.send` idempotent. A retry after
a dropped connection therefore never sends twice. A refusal, or six failed
tries, puts the text back in the composer.

Sending while a run goes on steers it. Alt+Enter queues a follow-up instead,
and Escape stops the run. The composer's Send/Steer button has a 44 × 44 px
tap target on devices with a coarse primary pointer.

Drafts live in the worker as the `alex.draft` state, so a draft follows the
owner between devices. An accepted send clears the draft only if the draft
text still matches.

## Hands-free mode talks through a local helper

The composer turns hands-free on for the current conversation. The phone
records with Web Audio and plays the final answer in English. It does not
use browser speech APIs. FluidAudio v0.18.3 runs on the Mac: Silero handles
speech detection on the CPU in 4,096-sample hops, Parakeet Ultra recognizes
English and Spanish on the Neural Engine, and Pocket TTS English 18m speaks
at a fixed voice and speed using the Neural Engine and CPU.

- **Session.** The owner-only `/voice` WebSocket carries control events as JSON,
  mic audio as 16 kHz PCM16, and speech as 24 kHz PCM16. Over stdio, a
  one-byte kind, four-byte session tag, and four-byte length precede each
  payload. The server validates control messages and audio frame headers
  and routes only the current session's output. The browser reads each
  speech ID and discards audio from replaced or interrupted replies.
  A slow connection drops audio rather than disconnecting. Starting on
  another page ends the old session. Locking the phone, hiding the page,
  or leaving the conversation turns the mode off.
- **Helper.** On macOS 15 or later, the plugin builds the helper on first use
  and after source changes. A connection that joins during an active build
  sees the building status without starting another build. The host serves
  the helper command and idle timeout through `VoiceSettings`. The first
  session downloads and loads the models. The helper stays warm for five minutes after the last session,
  then exits. A separate process returns the model memory on exit, contains
  Core ML crashes, and can be replaced on plugin reload without restarting
  Alex.
- **Speaking sends.** About 0.8 seconds of silence ends an utterance. The
  phone shows the transcription for 1.5 seconds before sending through the
  outbox, steering a running agent just like Enter. Talking again during
  the countdown appends to the same message. The exact words **stop**,
  **cancel**, and **repeat** stop the run, drop a pending message, and
  replay the last spoken answer. The phone requests echo cancellation and
  requires two consecutive speech hops to interrupt playback. It generates
  short tones when it sends and when a run ends.
- **The prompt follows the page.** While a page holds `alex.voice`, the
  worker adds the stable `hands_free` prompt section. It asks for one to
  three short sentences in English. Adding or removing the section misses
  the prompt cache on the next turn; between toggles the section stays
  unchanged. The phone reads the new final answer at the end of the run,
  omitting code blocks and other content meant for the screen. The
  transcript is unchanged. The page reads a transcript snapshot at each
  run transition without subscribing to streaming text. A plain session
  owns capture, playback, transport, and timers; the reducer decides when
  to send and which answer to speak.
- **Nothing new is saved from a session.** Audio and pending voice text
  stay in memory. Once sent, the transcription is an ordinary conversation
  message. The only new files in `ALEX_HOME` are the replaceable model
  cache and helper build.

## Search reads a rebuildable index

Search uses its own database, `server/search.sqlite`, which Alex can rebuild
from worker history. Search therefore never starts a worker, and losing the
index loses no conversation data.

Each worker sends its entries to the server in pages of 200, when it starts and
after each entry commit. The server keeps a cursor per branch. Each branch sends
only the entries after its fork point. The index holds only user and assistant
text. `ftsQuery` quotes each query word, so FTS5 syntax never reaches SQLite.

## Credentials stay on the server

`auth.json` is the only source of credentials. The providers plugin gives
pi-ai an auth context that ignores environment variables.
`FileCredentials.modify` holds a cross-process file lock for the whole
callback, OAuth refresh included, so two processes never refresh one token at
once. Login flows run in a server native, and credentials never cross a Chord
link.

Model catalogs come from pi.dev on top of the models bundled with pi-ai, as
in pi's coding agent. pi.dev reads pi-ai's version from the User-Agent and
serves the newest catalog that version can run, so new models appear without
an Alex release. Only the server fetches: at startup, every four hours, when a
provider connects, and when the owner presses **Refresh models**. It caches the catalogs in `model-catalog.json`; workers
read that file and reload it when it changes. A failed fetch keeps the cached
catalog. Tests turn fetching off with `createServer`'s
`fetchModelCatalogs: false`.

A connected provider shows every model until the owner narrows the list on
the provider's settings page. The `enabled_models` table stores the narrowed
list. Alex deletes a list that covers the whole catalog, so models that the
provider adds later appear. When a catalog drops a model, Alex removes its ID,
and a list left empty means every model again. The pickers show enabled models
plus the current choice, so disabling a model never changes a default or a
conversation's model.

## Owner access is full access

Owner access means running tools on the host computer, so Alex doesn't isolate
users from each other. Alex listens only on loopback, and remote access goes
through an HTTPS proxy. Chord checks the Host header, Origin, Fetch Metadata,
and WebSocket admission against the allowed hosts.

An owner link carries its one-time token in the URL fragment, which browsers
never send to servers. The page clears the fragment before it posts the token
to `/owner`. The `owner-link` command proves that it can read the signing key
through a loopback HMAC challenge, so the key never crosses HTTP.

Chord 1.5.2 has no redirect for a page that answers 401. The app page is
therefore a public route that sends anonymous browsers to `/signin`. Data
contracts and other routes deny access by default.

Responses use a nonce-based CSP. It allows `wasm-unsafe-eval` for the
Highlights lexer and keeps JavaScript `unsafe-eval` disabled. Because each
navigation needs a fresh nonce, the service worker never caches HTML.

## Tests run real processes

Most backend tests in `apps/backend/test/<area>/` run the real server and
worker processes with pi-ai's faux provider. Each path gets one end-to-end
test. A worker fixture copies the plugin folders unchanged and replaces only
`providers/registry.ts`. Web tests sit beside the module they test.
