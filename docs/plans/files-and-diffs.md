# Plan: project files, conversation changes, and review

Status: approved by the owner for implementation. Step 1 implemented: host git runner,
external snapshot store, attribution, worker tables, and model-step tracking.
Step 2 implemented: bounded file APIs, historical diffs, path boundaries, and
holder-scoped live watching. Step 3 implemented: lazy Pierre tool cards,
completed-step diffs, and turn summaries. Step 4 implemented: routed, responsive
files panel, searchable tree, and single-file views. Step 5 implemented: shared
draft comments, optimistic annotations and chips, and review messages delivered
through the normal outbox. All five implementation steps are complete.

Contract additions found necessary during integration: `revision: number` changes
when the display tree changes (same-count edits must refresh contents), and
`diffs` returns `changes: FileChange[]` for all paths, including content batches
not loaded yet. Direct file URLs are admitted by the owner-gated host HTML route.

Implementation note: Chord 1.5.2 reserves `release` on all references. The local
watcher-release method is therefore named `releaseHolder`; its behavior is the
planned `release` behavior.

The owner browses the conversation's folder and sees what the conversation
changed, as diffs. The owner comments on lines and sends the comments together
with a message. Tool cards in the transcript show better diffs. The UI is
designed for phones first. Rendering uses `@pierre/diffs` and `@pierre/trees`.

Read `docs/architecture.md` and `AGENTS.md` first. The plan follows their rules:
plugins import only `@alex/app/v1`, their host packages, and their own files;
there are no data migrations; and every commit updates the doc that describes
the behavior it changes.

## Decisions

- **Changes come from git snapshots, not from tool arguments.** Agents change
  files through `bash`, `sed`, codemode, and scripts as well as `edit` and
  `write`.
- **Change tracking needs git.** It runs whenever the conversation's folder is
  inside a git repository. Elsewhere, including scratch folders, the file tree
  and file reading still work, and the Changes tab says
  **Change tracking needs a git repository.**
- **One snapshot pair for each model step.** A step is one model response plus
  the tool round it called. Several tool calls in one step share one diff.
- **No separation from other writers.** A file counts once one of this
  conversation's steps changes it. Changes made while the conversation is idle
  never count by themselves. Changes made by the owner or another conversation
  while a step runs can count. Once a file counts, its conversation diff shows
  everything on disk.
- **Moving HEAD is not authoring.** Files changed only by a `git pull`,
  `checkout`, `switch`, `reset`, or `rebase` during a step don't count. Files
  in commits made during the step do count.
- **Alex writes nothing to the project's repository.** Snapshots live in a
  separate store that reads the project's objects.
- **Review comments belong with the composer draft.** They go out with the next
  message, through the same path as any message, including steer or follow-up
  while the agent works.
- **Verification:** the implementing agent uses Chrome device emulation. The
  owner checks on a real phone afterwards.

## Names and files

The plugin is named `files`, because the web app already has
`features/conversations/use-workspace.ts`.

| Path                                          | What it holds                                                        |
| --------------------------------------------- | -------------------------------------------------------------------- |
| `apps/backend/plugins/files/package.json`     | `{ "name": "@alex/files", "private": true, "type": "module" }`       |
| `apps/backend/plugins/files/contract.ts`      | Schemas, `FilesData` (local), `ConversationFiles` (remote)           |
| `apps/backend/plugins/files/worker.ts`        | The worker facet: objects, Durable hooks, the folder watcher         |
| `apps/backend/plugins/files/store.ts`         | The snapshot store: create, snapshot, refs, maintenance              |
| `apps/backend/plugins/files/attribution.ts`   | Which files a step counts                                            |
| `apps/backend/plugins/files/tables.ts`        | Worker tables                                                        |
| `apps/backend/plugins/files/paths.ts`         | Path checks and conversions                                          |
| `apps/backend/src/app/v1/node/git-process.ts` | `runGit`, a binary-safe git runner exported from `@alex/app/v1/node` |
| `apps/backend/test/files/`                    | Backend tests                                                        |
| `apps/web/src/features/files/`                | Web hooks, panel, views, and review helpers                          |

Host wiring changes, which are allowed in `apps/backend/src/`:

- `src/app/v1/node.ts` exports `runGit` from `node/git-process.ts`.
- `plugins/projects/files.ts` gets `listFiles(env, dir)`, taken out of
  `createFileSearch`'s private `load` (the `listFiles` call with the `walk`
  fallback). `createFileSearch` calls it, and `src/app/v1/worker.ts` exports
  it next to `createFileSearch`.
- `src/app/v1/index.ts` adds `"file_not_found"`, `"step_not_found"`, and
  `"too_many_comments"` to `ErrorCode`.

## `runGit`

Plugins can't import `node:child_process`, so `@alex/app/v1/node` gets one
helper:

```ts
runGit(
  args: readonly string[],
  options: {
    cwd: string;
    env?: Record<string, string>; // merged over process.env
    timeoutMs?: number;            // default 30_000
    maxBytes?: number;             // stdout limit, default 64 MiB
    input?: string;                // stdin, for atomic update-ref batches
  },
): Promise<{ code: number; stdout: Buffer; stderr: string }>;
```

- It uses `execFile("git", args, …)` with `encoding: "buffer"`.
- It always sets `GIT_TERMINAL_PROMPT=0`, `GIT_OPTIONAL_LOCKS=0`, and
  `LC_ALL=C`. `GIT_OPTIONAL_LOCKS=0` stops read-only commands on the project
  (`rev-parse`, `log`) from refreshing its index.
- It rejects when git can't be started or the call times out. A nonzero exit
  resolves with `code`, so callers decide what the exit means.

Snapshots always run git on the host. They do not go through pi-env.

## Snapshot store

### Location and creation

There is one store for each repository's common git folder, shared by its
worktrees and by every conversation on that repository.

1. Run `git -C <cwd> rev-parse --show-toplevel --path-format=absolute
   --git-common-dir --git-dir` and resolve the real path of each result. Call
   them `root`, `common`, and `gitDir`. Also run
   `git -C <cwd> rev-parse --show-prefix` and call the result `prefix`: the
   conversation folder relative to `root`, with a trailing `/`, or empty.
2. The store is `<ALEX_HOME>/snapshots/<key>/`, where `key` is the first 16 hex
   characters of the SHA-256 of `common`.
3. If the store doesn't exist yet:
   - Run `git init --bare -q` in a temporary folder beside it.
   - Write `objects/info/alternates` containing `<common>/objects`.
   - Rename the folder into place. If the rename fails because the store
     already exists, delete the temporary folder and use the existing store.
4. Before each snapshot, copy `<common>/info/exclude` to `<store>/info/exclude`
   when the two differ, so the project's local excludes apply.

The store's own config is the only repository config git reads. The project's
`.git/config` is never read; global config still applies.

### The conversation's index

Each conversation's index lives at `workers/conversation/<id>/snapshot.index`.
The first time:

- If `<gitDir>/index` exists and `<gitDir>` has no `sharedindex.*` file, copy
  it. Git then re-reads only the files whose stat data changed.
- Otherwise, run `read-tree HEAD`, or `read-tree --empty` before the first
  commit.

The conversation's worker data is deleted with the conversation, so the index
goes with it.

### Every git call on the store

```text
git --git-dir=<store> --work-tree=<root>
    -c core.fsmonitor=false -c core.splitIndex=false
    -c core.quotepath=false -c gc.auto=0 -c core.hooksPath=/dev/null
    <command>
env: GIT_INDEX_FILE=<worker dir>/snapshot.index
```

### Taking a snapshot

1. **Find large untracked files.** Run
   `ls-files --others --exclude-standard -z -- ":(top)<prefix>"` and stat each
   result. Files over 2 MiB are skipped.
2. **Stage.** Run `add -A -- ":(top)<prefix>"`, plus
   `":(exclude,literal,top)<path>"` for each skipped file.
   - If git refuses a nested repository that has no commit
     (`does not have a commit checked out`), add an exclude for that folder and
     retry once.
   - Nested repositories with commits and submodules are recorded as links.
3. **Write the tree.** Run `write-tree`. The result is `tree`.
4. **Read HEAD.** Run `git -C <cwd> rev-parse --verify -q HEAD` against the
   project's own repository. Its output is `head`, or `null` before the first
   commit.

A snapshot is `{ tree, head, at }`, where `at` is `Date.now()` taken before
step 1.

All git calls for one conversation run one at a time, in a promise queue kept in
the worker object's `self.open` value.

### Refs and maintenance

- After a step is recorded, its start and end trees get refs in the store:
  `refs/alex/<conversationId>/<tree>`, written with one `update-ref --stdin`.
  Refs keep the trees safe from git's pruning.
- After a step, if at least ten minutes have passed since the last check, run
  maintenance under `<store>/alex-maintenance.lock`. Create the lock with
  `O_EXCL`; a lock older than ten minutes is treated as stale.
  1. Delete the refs of conversations whose worker folder
     (`conversationDirectory(home, id)`) no longer exists.
  2. Run `pack-refs --all`, then `repack -a -d -l -q`. `-l` keeps objects that
     the project already has out of the store's packs.
  3. Run `prune --expire=1.hour.ago`. The delay protects objects that another
     conversation's snapshot has just written.

## When snapshots happen

A turn usually has several steps, and each step gets its own snapshot pair:

```text
Owner: "fix the failing test"
├─ Step 1: read(a.ts), bash(npm test)          S0 → S1  nothing changed, no row
├─ Step 2: edit(a.ts)                          S1 → S2  a.ts
├─ Step 3: bash(sed -i … b.ts), bash(npm test) S2 → S3  b.ts
└─ Step 4: answer "Done", no tools             no snapshot
```

The turn's diff is S0 → S3. Steps give each tool round its own changed-files
row. Changes made while the conversation is idle fall between snapshot pairs
and never count by themselves.

The worker facet contributes one Durable extension, `alex.files`, to
`Extensions`, following `coding-tools/worker.ts`. Its hooks call into the
`FilesData` object, which keeps the in-memory state in `self.open`.

| Hook                                      | What it does                                                                                                                                                                                                                                                           |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hook(GenerationTask, { beforeRequest })` | If no tool round is open, start a snapshot without waiting and keep the promise as the pending start. When the snapshot finishes, store it in the `pending` table with `round = false`. Return `undefined`, so the request is unchanged.                               |
| `hook(ToolTask, { beforeTool })`          | Skip calls that have `parent` (nested calls). The first call of a round marks the round open, waits up to five seconds for the pending start, then writes `pending` with `round = true`. Later calls of the same round only wait for that write. Never block the call. |
| `hook(GenerationTask, { afterTools })`    | Take the end snapshot, record the step (see below), delete `pending`, and close the round. Always resolve; log errors with `console.error`.                                                                                                                            |

Rules:

- **No repository:** every hook returns at once. `beforeRequest` re-checks for a
  repository when none was found before, so a `git init` during the
  conversation starts tracking.
- **No pending start at `beforeTool`** (after a worker restart, for example):
  read the `pending` row. If there is none, take a snapshot now and wait for
  it, again for at most five seconds.
- **Timeout or failure:** if the start snapshot times out or fails, the step is
  recorded as untracked. The tool always runs.
- **Retries:** when Durable retries the model request, `beforeRequest` runs
  again and replaces the pending start. No tools ran in between.
- **Replay after a crash:** if a tool round is replayed, the `pending` row with
  `round = true` keeps its original start.

## Recording a step

`afterTools(assistant, results, api)` has the end snapshot `E` and the pending
start `S`.

1. **Turn key.** Read `LiveDoc` with
   `api.snapshot(LiveDoc, api.conversationId, ctx)`. The turn key is
   `live.run?.first ?? assistant`. Steered messages join the same run, and a
   continue keeps the failed run's `first`, so both stay in one turn.
2. **Untracked step.** If `S` is missing, insert the step with
   `untracked = true` and no files, then stop.
3. **Candidates.** If `S.tree === E.tree`, record nothing. Otherwise list the
   candidates with
   `diff-tree -r -z --no-renames --name-status S.tree E.tree -- ":(top)<prefix>"`.
4. **Counted files** (`attribution.ts`):
   - If `S.head === E.head`, every candidate counts.
   - Otherwise, a candidate counts if any of these hold:
     - It differs between `S.head` and `S.tree`: uncommitted work at the start.
     - It differs between `E.head` and `E.tree`: uncommitted work at the end.
     - It appears in
       `log --format= --name-only -z --since=@<floor(S.at/1000)> S.head..E.head`:
       commits made during the step.
   - Before the first commit, use the empty tree
     `4b825dc642cb6eb9a060e54bf8d69288fbee4904` in place of a missing head, and
     `E.head` alone in place of `S.head..E.head`.
   - Pass all head and tree paths with `-z` and the same pathspec.
5. **Counts.** Run
   `diff-tree -r -z --no-renames --numstat S.tree E.tree -- <counted paths>`.
   Binary files show `-` for their counts; store 0 with `binary = true`.
6. **Write rows.** In one `self.tx`, insert `steps` and `step_files`, and upsert
   `files`:
   - A new path gets `base_tree = S.tree` and `first_entry = assistant`.
   - Every counted path sets `last_entry = assistant`.
7. **Refs.** Write the refs for `S.tree` and `E.tree`.
8. **State.** Refresh `changes` (see below), using `E.tree` as the current
   tree.

All paths in tables and in the API are relative to the conversation folder:
strip `prefix` from repository paths. Pathspecs use `:(top)` with `prefix`
added back.

## Worker tables (`tables.ts`)

Columns use `defineTable` as in `projects/server.ts`. Entry IDs are stored as
`str()`, as `Chat` exposes them.

`root` is the real path of the work tree and `branch` the checked-out branch at
the end of the step (`""` when detached). Nothing reads them yet; they record
where each step ran, for the git branches and worktrees work on the roadmap.

| Table              | Key                       | Columns                                                                                                             |
| ------------------ | ------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `files_steps`      | `entry`                   | `entry`, `turn`, `root`, `branch`, `start_tree`, `start_head`, `end_tree`, `end_head`, `untracked: bool`, `at: int` |
| `files_step_files` | `entry`, `path`           | `entry`, `path`, `status` (`A`/`M`/`D`), `additions: int`, `deletions: int`, `binary: bool`                         |
| `files_files`      | `path`                    | `path`, `base_tree`, `first_entry`, `last_entry`                                                                    |
| `files_pending`    | `id` (always `"current"`) | `id`, `tree`, `head`, `at: int`, `round: bool`                                                                      |

## Views of changes

The panel and the transcript show three views.

**This conversation**

- **Files:** the rows of `files_files`.
- **Current tree:** `E.tree` after a step. While the panel is open, a display
  snapshot taken after the folder watcher reports a change: the same snapshot
  steps take, but nothing is recorded.
- **Status and counts:** group the files by `base_tree`. For each group, run
  `diff-tree -r -z --no-renames --name-status` and `--numstat` from
  `base_tree` to the current tree, limited to the group's paths.
- A file with no difference is left out, so a file reverted to its base drops
  out of the list.

**This turn**

- **Steps:** the turn's steps, ordered by `entry`.
- **Diff:** the first step's `start_tree` against the last step's `end_tree`,
  limited to the union of the steps' counted files. Turn diffs never read the
  disk.
- If any step of the turn is untracked, the view says
  **Some changes in this turn weren't tracked.**

**One step**

- `start_tree` against `end_tree` for the step's counted files.

## Contract (`files/contract.ts`)

Types are given in TypeScript; write them with the schema helpers from
`@alex/app/v1`, as `projects/contract.ts` does.

```ts
type FileStatus = "added" | "modified" | "deleted";
type FileChange = {
  path: string; // relative to the conversation folder
  status: FileStatus;
  additions: number;
  deletions: number;
  binary: boolean;
};
type Step = {
  entry: string; // the assistant entry ID
  turn: string; // the turn key
  untracked: boolean;
  files: FileChange[]; // at most 200
  more: number; // files past the 200 listed
};
type Repo = { root: string; branch: string | null; head: string | null } | null;

type ChangesView =
  | { kind: "conversation" }
  | { kind: "turn"; turn: string }
  | { kind: "step"; entry: string };

type Side =
  | { kind: "text"; text: string }
  | { kind: "missing" }
  | { kind: "binary"; size: number }
  | { kind: "tooLarge"; size: number } // over 1 MiB
  | { kind: "unavailable" }; // object pruned from the project

type FileDiff = { path: string; status: FileStatus; old: Side; new: Side };
```

**`FilesData`** is a `local("alex.files-data", { params: {} })` worker object.
Its members:

- State:
  - `repo: Repo`
  - `changes: FileChange[]` for the conversation view
  - `steps: Step[]` for steps with changes, plus untracked steps
- Methods:
  - `files({})` returns `{ paths: string[]; truncated: boolean }`.
  - `read({ path })` returns `Side`.
  - `diff({ path, view })` returns `FileDiff`.
  - `diffs({ view })` returns `{ files: FileDiff[]; more: string[] }`.
    - At most 50 files and 4 MiB of text come back with contents.
    - The paths in `more` are listed without contents; load them through
      `diff`.
  - `hold({})` and `release({})` count holders for the folder watcher.

**`ConversationFiles`** is a
`remote("alex.conversation-files", { params: { conversation: str() }, hostAddress: conversationHost })`
object.

- Its `owner` variant exposes the state above plus `files`, `read`, `diff`,
  and `diffs`, through `ownerMethods`.
- The factory calls `requireOwner(principal)`.
- It calls `data.hold` in a `self.open` whose close calls `data.release`. While
  at least one holder exists, `FilesData` watches the folder (see below).

Inputs:

- `path` is `str({ min: 1, max: 4096 })`.
- `entry` and `turn` use the entry ID pattern from `chat/contract.ts`.

## Paths and reads (`paths.ts`)

Check every `path` before use:

1. Reject, with `invalid`, a path that is empty, absolute, or starts with `~`;
   that contains NUL or `\`; or that has an empty, `.`, `..`, or `.git`
   segment.
2. Join it to the conversation's `cwd`, resolve the real path of the nearest
   existing ancestor, and reject with `forbidden` if the result leaves the real
   `cwd`.

`read` and the disk side of diffs:

- A file over 1 MiB is `tooLarge`.
- A NUL byte in the first 8,000 bytes makes the file `binary`.
- A missing file is `missing`. A missing path in `read` fails with
  `domainError("file_not_found", "File not found")`.

Tree sides:

- Read blobs with `cat-file -s` for the size, then `cat-file blob <tree>:<path>`.
- Reads run in parallel, at most eight at a time.
- An object that is missing from both the store and the project is
  `unavailable`.

`files` calls `listFiles(harness().environments.createEnv(cwd), cwd)`, the
listing behind `@` suggestions:

- It respects `.gitignore` and skips `node_modules` and `.git`.
- It stops at 50,000 entries and reports `truncated`.
- It returns file paths only. The tree infers folders from them.

## Watching and state updates

`repo` is read when `FilesData` opens and again at each `beforeRequest` while it
is `null`. Branch and head come from
`git -C <cwd> rev-parse --abbrev-ref HEAD` and `rev-parse --verify -q HEAD`.

While the holder count is above zero, watch the folder through the
conversation's execution environment, as p2 does in
`../pi/apps/p2/plugins/workspace/environment.ts` (`watch`):

```ts
const env = environments.createEnv(cwd);
const targets = [
  { path: cwd, recursive: true, exclude: { names: [".git", "node_modules"] } },
  { path: `${gitDir}/HEAD` },
  { path: `${gitDir}/index` },
];
const watcher = await env.watch(targets, onChange, ctx);
```

- The environment's watcher works on macOS and Linux. It uses native events,
  falls back to polling on file systems that don't report changes, and stops
  with `failed` past 10,000 folders.
- `onChange` debounces for 500 ms. Then, if no tool round is open, it takes a
  display snapshot and refreshes `changes` when the tree differs from the last
  one. During a tool round it waits for `afterTools`, which refreshes anyway.
- `overflow` is treated as a change.
- After `failed`, log the error and fall back to a display snapshot every five
  seconds until the last holder releases.
- Start the watcher when the first holder arrives and stop it, with
  `watcher.stop(ctx)`, when the last one leaves. Start it with
  `withoutAbortSignal(ctx)`, since it outlives the call.
- The watcher also re-reads `repo`, so a branch switch made in a terminal
  shows within about two seconds.

Without a repository the watcher is not started: there are no changes to
refresh.

State uses `followNative` (see `providers/server.ts`) over a small in-memory
store that notifies on change. `steps` is read from the tables when the object
opens and updated after each recorded step.

## Review comments (chat plugin)

Comments are part of the draft document, `alex.draft`, which becomes
`{ text, comments, updatedAt }`. Raise its `version` to 2 and add `comments: []`
to `initial`. Old drafts are not migrated.

### Schema

In `chat/contract.ts`:

```ts
type ReviewComment = {
  id: string; // UUIDv7, chosen by the page
  path: string; // relative to the conversation folder
  view: "diff" | "file";
  side: "additions" | "deletions"; // "additions" for file views
  start: number; // first line, 1-based, on `side`
  end: number; // last line, inclusive
  quote: string; // the lines as shown when written; at most 20 lines, 8,000 characters
  text: string; // 1–4,000 characters
  createdAt: number;
};
```

### Worker

In `chat/worker.ts`:

- **Document.** `draftSchema` gains `comments: arr(reviewComment)`. Every
  comment change also sets `updatedAt`, so other devices pick it up.
- **`DraftData` gains:**
  - `addComment(comment)`: idempotent by `id`. Adding a 101st comment fails
    with `domainError("too_many_comments", "Up to 100 review comments")`.
  - `updateComment({ id, text })` and `removeComment({ id })`.
  - `clearSent({ text, comments })`: clears the text as today, and removes only
    the listed comment IDs.
- **`save({ text })` keeps the comments**: it only replaces the text. On the
  page, `use-server-draft.ts` and `draft-sync.ts` keep syncing the text alone;
  comments come straight from `Chat.draft.comments`, because every comment
  change is its own call.
- **`Chat` gains** `addComment`, `updateComment`, and `removeComment` in
  `methods`, so `CHAT_METHODS` covers them. Its `draft` state already carries
  the comments.
- **`send` gains an optional input,**
  `draft: { text: string; comments: string[] }`: what the message took from the
  draft. When the send is fresh, the worker calls
  `drafts.clearSent(input.draft ?? { text: textOf(input.content), comments: [] })`.

### Message format

`apps/web/src/features/files/review.ts` exports
`reviewMessage(text, comments)`. It is adapted from p2's `reviewMessage` in
`../pi/apps/p2/plugins/workspace/file.tsx` and carries the
`Adapted from … (MIT)` header.

```text
<typed text, if any>

Review comments:

src/a.ts:12-14 (removed lines)
> const x = 1;
> const y = 2;
Rename these.

src/b.ts:3
> export function run() {
Add a docstring.
```

- The location is `path:start` for one line and `path:start-end` for a range.
- `(removed lines)` appears only for `side: "deletions"`.
- Comments are sorted by path, then by `start`.

### Sending

- `Outgoing` in `outbox.ts` gains `draft: { text: string; comments: string[] }`.
  `use-outbox.ts` passes it to `send`.
- The composer's **Send** is enabled when the text isn't blank or at least one
  comment exists.
- It sends `reviewMessage(text, comments)` with the current `whenBusy` choice.
  The draft's text and the comment IDs go along.
- Chips whose IDs are in a pending outgoing message are hidden at once.
- If the server refuses the message, its text returns to the composer as today.
  The comments were never removed, so their chips show again.

## Web

### Dependencies and setup

- Add `"@pierre/diffs": "1.6.4"` and `"@pierre/trees": "1.0.0"` to
  `apps/web/package.json`. Both use the app's React 19 and shiki 4.
- `features/files/pierre.tsx`:
  - It exports `PierreProvider`, a `WorkerPoolContextProvider` with
    `poolSize: 2`, a worker factory of
    `new Worker(new URL("@pierre/diffs/worker/worker.js", import.meta.url), { type: "module" })`,
    and `highlighterOptions.theme: { light: "pierre-light", dark: "pierre-dark" }`.
  - It exports `useDiffOptions()`, which returns stable options:
    - `theme: { light: "pierre-light", dark: "pierre-dark" }`
    - `themeType` from `useTheme()`
    - `overflow: "wrap"`
    - `diffStyle: "unified"`, or `"split"` when the owner picks it on a viewport
      of `lg` or wider
- Everything under `features/files/` that imports Pierre loads through
  `React.lazy`, so the first bundle doesn't include it. `npm run build` must
  show Pierre in separate chunks.
- The CSP already allows `worker-src 'self'` and inline styles. Change nothing
  there.

### Data hooks

- `use-conversation-files.ts`:
  - Holds `ConversationFiles` with `useContract`, imported from
    `@plugins/files/contract`.
  - Reads `repo`, `changes`, and `steps` with `useWatch`.
  - Returns them with typed `files`, `read`, `diff`, and `diffs` callers.
- `ConversationPage` holds it while a conversation is open, because the header
  badge and the transcript rows need its state.

### Routes

- `layout.tsx` matches `/c/:conversationId/*?` instead of `/c/:conversationId`.
  `use-active-conversation.ts` uses the same pattern.
- `features/files/routes.ts` exports:
  - `filesPath(id)` → `/c/<id>/files`
  - `filePath(id, path, line?)` → `/c/<id>/files/<segments>?line=<n>`, with
    each path segment encoded
  - `parseFilesRoute(location)` → `{ panel: false }` or
    `{ panel: true; tab; view; path?; line? }`
- Query parameters on `/files` choose the tab and view:
  - `tab=changes` (default) or `tab=all`
  - `view=conversation` (default) or `view=turn&turn=<key>`

### Header

`conversation-header.tsx` gets a **Files** button (lucide `FolderTree`):

- It shows a badge with `changes.length` when the count is greater than 0.
- Its accessible label is `Files, N changed`.
- It navigates to `filesPath(id)`.

### Panel layout

`features/files/files-panel.tsx`:

- **Phones (below `md`):** a `fixed inset-0 z-40` page over the chat. The chat
  stays mounted underneath, so going back keeps its scroll position. The panel
  uses `safe-top` and `safe-bottom` and `overscroll-contain`. Back is the
  browser's back.
- **Desktop (`md` and up):** a panel beside the chat inside `ConversationPage`.
  - Its width is set by a drag handle, kept in `localStorage` under
    `alex.files.width`, and limited to 320 px–70 vw. The default is 45 vw.
  - A close button navigates to `/c/<id>`.
- **Top bar:**
  - Back or close.
  - Tabs **Changes** and **All files** (`role="tablist"`).
  - On Changes, a segmented control **Conversation | Turn** and a summary
    `N files +A −D`.
  - Every target is at least 44 px tall.
- **Empty states:**
  - No repository: **Change tracking needs a git repository.** The All files
    tab still works.
  - No changes: **No changes yet.**
  - Loading: skeleton rows.
  - Errors: the message, with **Try again**.

### Changes tab

- **Load and render.** Load with `diffs({ view })` and render one Pierre
  `CodeView` filling the panel.
  - Items are `{ id: path, type: "diff", fileDiff: parseDiffFromFile(old, new), version }`.
    `version` increases each time new contents arrive for that path.
  - Paths in `more` render as collapsed items with a **Load** button, which
    calls `diff`.
- **Options:** `useDiffOptions()` plus `stickyHeaders: true`. Unchanged
  regions stay collapsed through Pierre's default `expandUnchanged: false`.
- **Header of each file:** `renderHeaderMetadata` shows `+A −D`. On phones, the
  file name sits on its own line above the middle-truncated folder.
- **Sides that aren't text:** a binary, too-large, or unavailable side renders
  as a file item with a one-line note instead of a diff, such as
  **Binary file, 24 KB** or **Too large to show (3.2 MB)**.
- **Turn view:** turns are the distinct `turn` values in `steps`. The view
  defaults to the newest, with a select listing turns by time, newest first.
- **Opening a file:** tapping a file header opens `filePath(id, path)`.

### All files tab

- An `@pierre/trees` `FileTree`, from `useFileTree`:
  - `paths` from `files()`
  - `search: true`
  - `itemHeight: 44` below `md`, the default above
  - `initialExpansion: "closed"`
- `model.resetPaths` runs when `files()` answers again.
- `model.setGitStatus` receives the changes, mapped to `added`, `modified`,
  and `deleted`.
- Selecting a file (`onSelectionChange`) opens `filePath(id, path)`.
- If `truncated`, a note says **Showing the first 50,000 files.**

### One file

`features/files/file-view.tsx`:

- **Changed files** (in the current view) open on **Diff**, a `MultiFileDiff`
  of the view's sides. A **Diff / File** toggle switches to the whole file.
- **Other files** render in `File` from `read`.
- **`?line=`** scrolls to that line and highlights it with `selectedLines`.

### Comments in diffs and files

These work in `MultiFileDiff`, `File`, and `CodeView`:

- **Selecting lines.** Pass `enableLineSelection: true` and
  `onLineSelectionEnd(range)`. Tapping a line number selects one line;
  dragging selects a range.
- **Starting a comment.** While a range is selected, a pinned bar shows
  **Comment on lines X–Y**. Tapping it adds an editing annotation at the range's
  last line.
- **The editor.** `renderAnnotation` renders a textarea with **Save** and
  **Cancel**. Save calls `chat.addComment`, built with:
  - `quote` from the side's text: `deletions` uses the old file, `additions`
    uses the new file
  - `id` from `uuidv7()`
- **Saved comments** render as annotations from `lineAnnotations`, with **Edit**
  and **Delete**.
- **Outdated comments.** A comment whose `quote` no longer matches the lines
  now shown at its range is marked **Outdated** and keeps its text.
- **Optimistic updates.** Adds, edits, and deletes go through
  `useOptimisticCall`.
- **Back to the chat.** While comments exist, a pinned **Comments (N) · Back to
  chat** bar at the bottom of the panel returns to `/c/<id>`.

### Composer chips

- `composer.tsx` shows the conversation's comments above the input as
  removable chips. Use `components/ui/attachment.tsx` if it fits.
- Each chip reads `path:start` or `path:start-end`, with an **Outdated** mark
  when it applies.
- Tapping a chip opens `filePath(id, path, start)`. The × removes the comment.

### Transcript

- **Edit cards** (`conversation-tool.tsx`):
  - Add `patch: opt(str())` to `detailsSchema`.
  - When `details.patch` exists, render a lazy `PatchDiff` with
    `useDiffOptions()` instead of the `<pre>`.
  - The title becomes `edit · path +A −D`, counted by
    `patchCounts(patch)` in `features/files/patch.ts`.
- **Write cards** render the written content in a lazy `File` named after the
  path, instead of the `<pre>` and **Show all**.
- **Step rows.**
  - In `conversation-view.tsx`, after the last `toolCall` item whose `entryId`
    equals a step's `entry`, render `StepChanges`.
  - Collapsed, it reads **Changed N files +A −D**, or **Changes not tracked**
    for an untracked step.
  - Expanded, it loads `diffs({ view: { kind: "step", entry } })` and renders
    a `CodeView` of at most 60 vh.
- **Turn summaries.**
  - After the last item of each turn that has changes, render `TurnChanges`:
    one line per file with counts, each linking to
    `/c/<id>/files/<path>?view=turn&turn=<key>`.
  - A turn ends before the item whose `entryId` is the next turn's key, or at
    the end of the transcript once the conversation isn't busy.
- **Expanding.** Diffs mount only when expanded, and never while a step's
  tools are still running.
- **Removed:** the `diff-added` and `tool-output` diff styles in `index.css`
  once nothing uses them.

## Tests

### Backend: `apps/backend/test/files/`

`test/support/workers.ts` changes:

- `create` gains an option `projectId?: string`. Tests add a project with
  `Projects.add({ path })`.
- A helper `gitRepo()` makes a temporary repository, sets `user.name` and
  `user.email`, and commits `a.txt` and `b.txt`.

Faux responses call `bash` with portable commands such as
`printf 'x\n' >> a.txt`; never use `sed -i`. Each test holds
`ConversationFiles` and waits with `until` on its state.

| Test                                                           | Expectation                                                                                                                         |
| -------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `bash` appends to `a.txt`                                      | `a.txt` is in `changes` and in its step, with `additions: 1`                                                                        |
| Codemode writes `b.txt` through `tools.write`                  | `b.txt` is counted in that step                                                                                                     |
| Owner edits `b.txt` between turns, then turn 2 changes `a.txt` | `b.txt` is not in `changes`                                                                                                         |
| After turn 1 counts `a.txt`, the owner appends to it           | the conversation diff shows the owner's line                                                                                        |
| Create, delete, and revert                                     | a created file has `old.kind === "missing"`, a deleted file `new.kind === "missing"`, a file restored to its base drops out         |
| Step runs `git checkout -q other`, which changes `c.txt`       | `c.txt` is not counted                                                                                                              |
| Step edits `a.txt` and runs `git commit -qam x`                | `a.txt` is counted                                                                                                                  |
| Project `.git`                                                 | a hash of every file under `.git` is the same before and after a turn that edits through `bash`                                     |
| One turn with two tool steps and a steered message             | both steps share one `turn`; the turn diff covers both files                                                                        |
| Folder without git                                             | `repo` is `null`; `files` and `read` work; steps stay empty                                                                         |
| Paths                                                          | `..`, `/etc/passwd`, `.git/config`, and a symlink to outside the folder fail with `invalid` or `forbidden`                          |
| A 3 MiB untracked file                                         | not in any step                                                                                                                     |
| Comments                                                       | `addComment` twice with one ID keeps one; `send` with `draft.comments` clears only those IDs; a comment added during the send stays |
| Panel open, the owner appends to a counted file between turns  | `changes` shows the new counts within a few seconds                                                                                 |

### Web: Vitest, beside each module

- `review.test.ts`: message format, sorting, the deletions label, outdated
  detection.
- `routes.test.ts`: encoding paths with spaces and `#`, and parsing every route
  form.
- `patch.test.ts`: `patchCounts` on a pi edit patch.
- `turns.test.ts`: where turn summaries go, including a steered message.
- `conversation-tool.test.tsx`, under happy-dom: an edit result with
  `details.patch` renders the lazy diff component. Mock the Pierre module.

### Manual check in Chrome

Run `npm run dev` and open the owner link from `npm run owner-link`. Use a
project that is a git repository. In DevTools device emulation, check at
390×844 and 768×1024, then at a desktop size:

1. Ask the agent to edit two files with `bash`. Step rows and the turn summary
   appear, and the header badge shows 2.
2. Open **Files**. The Changes list scrolls smoothly, diffs wrap, and headers
   stick.
3. Switch to **Turn**, then **All files**. Search, open a file, and go back.
4. Comment on a range and on a single line. Chips appear in the composer.
   Send. The message contains both comments and the chips disappear.
5. Repeat in dark mode.

Record the commit, browser, sizes, and result in the commit message.

Implementation verification used headless Chrome 157.0.8103.51 through CDP,
with device metrics and touch emulation at 390×844 and desktop metrics at
1440×1000, in light and dark modes. An earlier panel pass also used 768×1024;
remaining checks were limited to phone and desktop at the owner’s request. An isolated owner-authenticated build on
port 3301 used the real backend/plugins and faux model responses (the owner’s
existing dev servers were left untouched). Verified bash tracking, step/turn
placement, counts, tree search, file/diff views, range and single-line comments,
annotations, chips, outdated detection after a disk edit, and comments-only
sending. A 200-line diff confirmed wrapping, scrolling, and sticky headers on
the phone; desktop checks covered split diffs and persisted keyboard resizing. A physical phone remains an owner check.

## Commits

Each commit updates the docs it changes: `docs/architecture.md` (snapshots and
the files plugin), `docs/configuration.md` (`snapshots/` and `snapshot.index`
in the files table), and this plan's status. Each commit passes
`npm run format:check`, `npm run typecheck`, `npm test`, and `npm run build`.

1. `feat(files): snapshots for each model step`: `runGit`, the store,
   attribution, the tables, the hooks, `repo`, `steps`, `changes`, and their
   tests.
2. `feat(files): file listing, reads and diffs`: `listFiles`, path
   checks, `files`, `read`, `diff`, `diffs`, the folder watcher, and their
   tests.
3. `feat(web): Pierre diffs in tool cards, step rows and turn summaries`.
4. `feat(web): files panel with changes, tree and file view`.
5. `feat(chat): review comments sent with the next message`, with the manual
   Chrome check.

## Known limits

- Snapshots read the project's objects in place. If the project prunes an object
  a snapshot needs, for example after a branch is deleted and garbage
  collected, that side shows as **No longer available**.
- Two conversations working in the same folder at the same time can count each
  other's changes. Git worktrees, on the roadmap, are the real fix.
- Several tool calls in one step share one diff.
