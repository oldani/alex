# Plan: git worktrees

Status: approved by the owner (roadmap item 5, worktree half). Branch
switching in the main checkout ("Branch selection refuses a dirty tree") is a
separate follow-up and is out of scope here.

## Goal

When the owner starts a conversation in a git project, they can choose to run
it in its own git worktree. Several agents can then work on one repository at
once without touching each other's files or the owner's checkout. Worktrees
are opt-in. The default stays as it is today: the conversation works in the
project folder. Folder projects and conversations without a project don't
change.

Worktrees outlive their conversations. Alex never deletes a worktree on its
own. The owner removes them in **Settings → Worktrees**, which shows what
each one would lose before it goes.

## Decisions

Confirmed by the owner:

1. **Opt-in.** The new-conversation page offers **Project folder** (the
   default, which is today's behavior) or **New worktree**. The choice appears
   only for git projects, and every new draft starts at **Project folder**.
2. **Branch prefix `alex/`.** A new worktree always gets a new git branch
   (`git worktree add -b`). The default name is `alex/<short>`, where `<short>`
   is 8 hex characters from the random part of the conversation ID. The owner
   can edit it. The base is any local or remote branch, by default the
   project's current branch. Alex passes `--no-track`, so a branch based on
   `origin/main` doesn't push to `main`.
3. **Folder `<ALEX_HOME>/worktrees/<id>/<repo name>`.** `<id>` is the
   conversation's ID, and `<repo name>` is the basename of the main
   repository's root. If the project is a subfolder of its git root, the
   conversation's `cwd` is the same subfolder inside the worktree.
4. **Alex never deletes a worktree automatically.**
   - Deleting a conversation, including through **Delete all settled…**,
     leaves its worktree. Settings then shows it as **Conversation deleted**.
   - Startup never removes a worktree.
   - The only removal is the owner's **Remove…** in Settings → Worktrees.
5. **Settings → Worktrees manages them.** It lists every worktree with its
   project, git branch, path, conversation, uncommitted changes, and commits
   that only its branch holds. The actions are **Open conversation**, **Copy
   path**, and **Remove…**. Removing:
   - is refused while the conversation is working;
   - asks for confirmation when there are uncommitted changes, stating how
     many will be lost;
   - keeps the git branch by default. **Also delete branch `alex/…`** is
     checked by default only when no other branch or remote ref holds its
     commits. When it does hold unique commits, the dialog says how many will
     be lost;
   - is checked again on the server: if the worktree has more changes or
     commits than the owner confirmed, the removal is refused
     (`worktree_changed`) and the dialog shows the new numbers.
6. **Every conversation branch shares the worktree.** The `/tree` branches
   already share the conversation folder, so they all work in the same
   worktree on the same git branch. Picking an earlier point doesn't revert
   files, the same as in a project folder today. In UI text, "branch" next to
   a worktree always means the git branch. Say "git branch" wherever both
   meanings could appear.

Following from those:

7. **One worktree per conversation.** A worktree is created with its
   conversation, and its ID is the conversation's ID. That makes
   `Conversations.create` idempotent without extra state. A conversation's
   `cwd` never changes, so it can't move into or out of a worktree.
8. **A removed worktree leaves a tombstone.** The row stays with state
   `removed`, so a conversation whose worktree was removed shows **Worktree
   removed** and can't send ("This conversation's worktree was removed. Start
   a new conversation."). A folder deleted by hand shows **Worktree folder
   not found**, and the conversation can't send either.
9. **A failed create rolls back its own worktree.** If `Conversations.create`
   fails (git, or the first send), the worktree it made in the same call is
   removed, because no conversation ever existed and the folder holds nothing
   but a fresh checkout. After a crash in the middle of creating, startup only
   finishes or prunes git's half-made metadata (see step 1). It never removes
   a working tree that git finished creating. That one becomes `ready` and
   shows in Settings. The owner accepted this exception to rule 4.
10. **Alex now writes to a project's `.git`, but only for worktrees:**
    `git worktree add/remove/prune`, and `git branch -D` when the owner asks
    for it. Everything else stays read-only. Update the architecture doc's
    "Alex never writes to the project's `.git`" sentence.
11. **No setup step.** A new worktree has no `node_modules`, `.env`, or other
    untracked files. A prompt section tells the agent this. A setup hook can
    come later.
12. **`apply_changes` is not offered in a worktree of Alex's own checkout.**
    This already follows from `developer/worker.ts`, because the worktree
    isn't inside the checkout, and it's correct: applying would ship the main
    checkout, not the worktree. Document it.

## Current code that matters

- `plugins/projects/server.ts`: project rows (`path`, `kind`, `git_root`), the
  `git` and `branches` methods built on `src/projects/git.ts`, and the polled
  `missing` follow.
- `plugins/conversations/server.ts`: `createOnce` resolves `cwd` (the project
  path or `scratch/<id>`), writes the row, sends the first message, and on
  failure deletes the row and data. `removeData`, `deleteSettled`, and the
  `onLive` sweep **stay unchanged**: they must never touch `worktrees/`. Add a
  comment saying so.
- `plugins/conversations/contract.ts`: `createSchema`.
- `plugins/status/contract.ts`: `StatusStore.statuses`, whose `working` field
  is used for the busy check.
- `src/app/v1/input.ts`: `metaFields` / `ChatMeta`, which is also the
  `alex.conversation` Durable doc. This plan doesn't change it: the worker
  only needs `cwd`.
- `plugins/files/git.ts`: `locate` uses `--git-dir --path-format=absolute`,
  so status, the watcher (`<gitDir>/HEAD`, `index`), diffs, and the log
  already work in a linked worktree. Prove it with a test.
- `plugins/resources/context-files.ts`: `findGitPaths` follows a worktree's
  `.git` file. Context files load from the cwd's ancestors, which for a
  worktree in `ALEX_HOME` are not the project's ancestors (see step 3).
- `plugins/developer/worker.ts`: an example of a worker facet that adds a
  prompt section through `Extensions`, decided once from `init.meta.cwd`.
- `src/app/v1/node/git-process.ts`: `runGit(args, { cwd, timeoutMs })`.
- `src/app/v1/index.ts`: the `ErrorCode` union.
- Web:
  - `features/conversations/use-workspace.ts`: the draft's project comes from
    `?project=`.
  - `features/composer/conversation-start.ts`: `Start`.
  - `features/composer/use-conversation-starts.ts`: `create`, `refused`,
    `restore`.
  - `pages/new-conversation-page.tsx`, `components/project-picker.tsx`.
  - `components/conversation-header.tsx`: **Project removed**.
  - `components/composer.tsx`: the read-only branch button uses
    `useProjectGit(projectId)`.
  - `components/delete-settled-conversations.tsx`.
  - `components/settings-modal.tsx`, with its sections list, and
    `components/project-settings.tsx` as the pattern for a section.
- Tests:
  - `test/support/git.ts`: `gitRepo()`.
  - `test/support/chord.ts`: `temporaryHome`, `clientOf`.
  - `test/support/workers.ts`: `workerFixture`.
  - `test/conversations/conversations.test.ts`, for how a server test is set
    up.

## Data model and storage

Read `docs/storage.md` first.

### New: `alex.worktree-data` table `worktrees` (v1)

The table is keyed by the conversation's ID. The conversations table doesn't
change: a conversation has, or had, a worktree exactly when this table has a
row with its ID.

| Column       | Type                                          | Meaning                                                            |
| ------------ | --------------------------------------------- | ------------------------------------------------------------------ |
| `id`         | `str()`, key                                  | The conversation's ID                                              |
| `projectId`  | `str()`                                       | The project it was created from. The row stays if it's removed     |
| `repo`       | `str()`                                       | The main work tree's root at creation; git commands run from there |
| `path`       | `str()`                                       | `<ALEX_HOME>/worktrees/<id>/<repo name>`                           |
| `subdir`     | `str({ default: "" })`                        | The project's path below its git root                              |
| `branch`     | `str()`                                       | Git branch name, without `refs/heads/`                             |
| `base`       | `str()`                                       | The ref the owner chose, such as `main` or `origin/main`           |
| `baseCommit` | `str()`                                       | The full SHA that `base` resolved to                               |
| `state`      | `str()`: `"creating"`, `"ready"`, `"removed"` | `removed` is a tombstone for the conversation's page               |
| `createdAt`  | `int()`                                       |                                                                    |
| `removedAt`  | `int({ default: 0 })`                         |                                                                    |

The table is new, so it needs no migration. Add it to the inventory in
`docs/storage.md`, and add `worktrees/<id>/<repo name>/` to "Files in
`ALEX_HOME`" in `docs/configuration.md`. The commit message says: "new
`worktrees` table; no existing data changes."

### Error codes

Add these to `ErrorCode` in `src/app/v1/index.ts`:

- `branch_exists`
- `branch_invalid`
- `worktree_failed`
- `worktree_not_found`
- `worktree_busy`
- `worktree_changed`

`branch_not_found` already exists.

## Contracts

### `plugins/worktrees/contract.ts`

```ts
export const worktree = obj({
  id: str(), // the conversation's ID
  projectId: str(),
  path: str(),
  displayPath: str(),
  branch: str(),
  base: str(),
  state: oneOf(["ready", "removed"]), // "creating" rows are not listed
  missing: bool(), // folder gone, polled like projects
  createdAt: int(),
});
export const newWorktree = obj({
  base: str({ min: 1 }),
  branch: str({ min: 1, max: 200 }),
});
const status = obj({
  changes: int({ min: 0 }), // porcelain entries, untracked included
  uniqueCommits: int({ min: 0 }), // commits that no other branch or remote ref holds
});
const removeInput = obj({
  id,
  deleteBranch: bool(),
  /** What the owner saw and confirmed; more of either is refused as `worktree_changed`. */
  confirmed: status,
});

export const WorktreeData = local("alex.worktree-data", {
  version: 1,
  params: {},
  members: {
    worktrees: arr(worktree),
    /** Idempotent by `id`: a ready row with the same git branch answers itself. */
    create: method(
      obj({ id, projectId: str(), ...newWorktree.properties }),
      obj({ worktree, cwd: str() }),
    ),
    /** Rolls back the create of `id` whose conversation failed to start. */
    rollback: method(obj({ id })),
    status: method(obj({ id }), status),
    remove: method(removeInput, obj({ branchDeleted: bool() })),
  },
});
export const Worktrees = remote("alex.worktrees", {
  version: 1,
  params: {},
  hostAddress: serverHost,
  variants: {
    owner: {
      state: { worktrees: arr(worktree) },
      methods: { status, remove },
    },
  },
});
```

`WorktreeData` gets `ProjectData`, for the project's path, and `StatusStore`,
for the busy check. `Catalog` gets `WorktreeData` to create. `WorktreeData`
never gets `Catalog`, which keeps the graph free of cycles. The page joins
worktrees with conversation titles itself.

### `plugins/conversations/contract.ts`

`createSchema` gains `worktree: opt(newWorktree)`; when it's absent, the
conversation works in the project folder, as today. Nothing else changes.
Follow `git log -p` on this file for whether to raise the remote's contract
`version`. Import `newWorktree` from the worktrees contract the way
conversations already imports `ProjectData`, or move it to `@alex/app/v1` if
the shared-schema rule calls for that.

## Implementation steps

Each step is one tested commit. Run format, typecheck, test, and build before
each one, as `AGENTS.md` says.

### Step 1: the `worktrees` plugin (server)

Files: `plugins/worktrees/{package.json,contract.ts,server.ts,git.ts}`. Copy
`package.json` from `plugins/projects`.

`git.ts`: small functions over `runGit`. Each throws `domainError` with git's
stderr in the message when it fails.

- `validBranch(repo, name)`: `git check-ref-format --branch <name>`. Throws
  `branch_invalid`.
- `branchExists(repo, name)`: `git show-ref --verify --quiet refs/heads/<name>`.
- `resolve(repo, ref)`: `git rev-parse --verify -q <ref>^{commit}`. Throws
  `branch_not_found`.
- `add(repo, path, branch, baseCommit)`:
  `git worktree add --no-track -b <branch> <path> <baseCommit>`, with
  `timeoutMs: 300_000` because large checkouts are slow.
- `remove(repo, path, force)`: `git worktree remove [--force] <path>`, then
  `git worktree prune`.
- `changes(path)`: counts the records of
  `git status --porcelain=v1 -z --untracked-files=all`.
- `uniqueCommits(repo, branch)`:
  `git rev-list --count refs/heads/<branch> --not --exclude=<branch> --branches --remotes`.
  `--exclude` must come right before `--branches`, and with `--branches` its
  pattern has no `refs/heads/` prefix. A missing branch counts 0.
- `deleteBranch(repo, branch)`: `git branch -D <branch>`.

`server.ts`, `host.serve(WorktreeData, …)`:

- `rows = self.table(Rows)`. `worktrees` is a live query (without
  `creating` rows) plus a `missing` follow for `ready` rows. Factor the
  polled-folder follow out of `projects/server.ts` into a helper in
  `@alex/app/v1/node`, and use it in both plugins instead of copying 60 lines.
- `create({ id, projectId, base, branch })`:
  1. If row `id` exists, answer it if it is `ready` with the same git branch.
     Otherwise throw `invalid("args", …)`.
  2. Read the project from `ProjectData.projects`. It must exist and not be
     missing. Detect git again (`git rev-parse --show-toplevel`), or throw
     `not_git`. `repo` is the root, and `subdir` is
     `relative(repo, project.path)`.
  3. Validate the git branch, refuse an existing one (`branch_exists`), and
     resolve `baseCommit`.
  4. Put the row with `state: "creating"`. Run
     `privateDirectory(<home>/worktrees/<id>)`, then `git.add`, then update
     the row to `state: "ready"`.
  5. If `git.add` fails, undo the same call's work: remove the `<id>` folder,
     run `git worktree prune`, delete the git branch if it exists and still
     points at `baseCommit`, delete the row, and throw `worktree_failed` with
     git's message.
  6. Answer `{ worktree, cwd: join(path, subdir) }`.
- `rollback({ id })`: only for a row created by this create call. Run
  `git.remove(force)` and delete the `<id>` folder. Delete the git branch only
  if it still points at `baseCommit`, then delete the row. It's best effort
  and logs failures.
- `status({ id })`: answers `{ changes, uniqueCommits }`. A missing folder
  has 0 changes.
- `remove({ id, deleteBranch, confirmed })`:
  1. The row must be `ready`; otherwise throw `worktree_not_found`.
  2. If `StatusStore.statuses[id]?.working`, throw `worktree_busy`.
  3. Read `status` again. If `changes > confirmed.changes`, or
     `deleteBranch && uniqueCommits > confirmed.uniqueCommits`, throw
     `worktree_changed` with the new status as details.
  4. Run `git.remove(repo, path, force: changes > 0)`, or only `prune` when
     the folder is already gone. Then delete the `<id>` folder.
  5. If `deleteBranch`, run `git.deleteBranch`.
  6. Update the row to `state: "removed"` and `removedAt: Date.now()`.
- `onLive`, which runs once at start: handle each `creating` row, which means
  a crash happened during a create.
  - If `path` is a finished work tree (`git -C path rev-parse --git-dir`
    succeeds), mark the row `ready`. It now shows in Settings, and the owner
    decides what to do with it.
  - Otherwise git never made a working tree. Prune git's metadata, delete the
    git branch if it points at `baseCommit`, remove the empty `<id>` folder,
    and delete the row.
  - Nothing else is removed at startup.
- Mutations of one ID run one at a time, through a `Map` of promise chains on
  the object (not at module scope).

`host.serve(Worktrees, …)`: `requireOwner` and `ownerMethods(data,
["status", "remove"])`.

Tests (`apps/backend/test/worktrees/worktrees.test.ts`, with `gitRepo()` and
a temporary home):

- Create makes `<home>/worktrees/<id>/<repo name>` on a new git branch at
  `baseCommit`, and a repeated create answers the same row.
- `branch_exists` and `branch_invalid` leave no folder and no row.
- A git branch based on a remote ref has no upstream (`--no-track`).
- Remove:
  - Clean, with `deleteBranch` → the folder and the git branch are gone, and
    the row is `removed`.
  - With changes beyond `confirmed` → `worktree_changed`, and nothing changes.
  - With `confirmed` matching → removed.
  - Without `deleteBranch` → the git branch stays.
  - A folder deleted by hand → pruned and marked `removed`.
- Startup: a `creating` row with a finished work tree becomes `ready`. A
  half-made one is pruned and leaves no row. A `ready` row whose folder is
  gone stays, marked `missing`.

### Step 2: conversations start in worktrees

`plugins/conversations/server.ts`, in `createOnce`, after the project check,
when `input.worktree` is set:

- Refuse it without `projectId` (`invalid("args", …)`).
- Call `worktrees.create({ id, projectId, ...input.worktree })`. Its `cwd` is
  the row's `cwd`, and `scratch` is false.
- In the existing `catch` cleanup, also call `worktrees.rollback({ id })`
  with `withoutAbortSignal`.
- A retry with the same `requestId` goes down the existing-row path and never
  creates again. `create` is idempotent by `id` anyway.

`removeData`, `deleteSettled`, and the `onLive` sweep stay as they are. Add a
comment that they leave `worktrees/` alone.

Tests (in `test/worktrees/`):

- `Conversations.create` with `worktree` → `meta.cwd` is inside the worktree.
  `ConversationFiles` reports the new git branch and sees an edit made in the
  worktree but not one made in the main checkout. This covers the files
  plugin in linked worktrees.
- A project in a subfolder of its repository → `cwd` is the same subfolder of
  the worktree.
- Without `worktree`, a git project's conversation works in the project folder
  and gets no worktree row.
- A failed first send (an unknown model or a failing faux provider) rolls
  back the worktree.
- **Delete all settled…** leaves the worktree's folder and row. The row is
  still `ready`.
- `remove` while the conversation is working → `worktree_busy`.

### Step 3: the agent knows it's in a worktree

- `plugins/worktrees/worker.ts`: a worker facet like `developer/worker.ts`.
  Once at start, if `init.meta.cwd` is inside `<init.home>/worktrees/`, run
  `git rev-parse --path-format=absolute --git-common-dir` and
  `git symbolic-ref --short HEAD` in the cwd. Then contribute an extension
  with one section, `worktree`:

  > This conversation works in its own git worktree at `<cwd>`, on git branch
  > `<branch>`. The project's main checkout is at `<dirname(commonDir)>`. Make
  > your changes here, not there, and don't switch git branches in this
  > worktree. The worktree started without untracked files such as
  > dependencies or `.env`; install or create what you need. Commit your work
  > on this branch.

  Keep the text stable across turns so that it doesn't break prompt caching.
- `plugins/resources/context-files.ts`: for a linked worktree whose root isn't
  inside its main repository, use the ancestors of the main repository's root
  in place of the worktree's own ancestors above its root. Otherwise a
  worktree in `~/.alex/worktrees` loses `AGENTS.md` files that sit above the
  repository, such as `~/Documents/repos/AGENTS.md`. The repository's own
  `AGENTS.md` comes from the worktree's checkout, and `findGitPaths` already
  gives `commonGitDir`. Add a case to `test/resources/context-files.test.ts`.
- `docs/configuration.md` (Resource locations): say how worktrees find
  context files.

### Step 4: web, choosing a worktree for a new conversation

- `features/worktrees/use-worktrees.ts`: the live `Worktrees` list, like
  `use-projects.ts`, looked up by conversation ID. `commands.ts` holds
  `worktreeStatus` and `removeWorktree`.
- `components/worktree-choice.tsx`: shown on the new-conversation page next to
  the project picker, only when the project has `kind === "git"`.
  - The trigger reads **in the project folder** (the default) or **in a new
    worktree on `alex/…`**.
  - The popover has **Project folder** and **New worktree**. **New worktree**
    shows a base combobox fed by `Projects.branches`, with local branches
    first, then remote ones, defaulting to `current`. It also shows a git
    branch name input, defaulting to `alex/<short>` and editable.
  - Use shadcn components from `components/ui/`, and make it work fully from
    the keyboard, like `project-picker.tsx`.
- Draft state: `?worktree=1` in the URL beside `?project=`, so that
  `goToDraft` and `restore` keep the choice. The base and branch name live in
  component state. Clear the choice when the project changes. `newChat`
  starts without it, so **Project folder** stays the default.
- `features/composer/conversation-start.ts`: `Start` gains
  `worktree: { base: string; branch: string } | null`. Pass it through
  `createConversation` (`features/conversations/commands.ts`) and
  `use-conversation-starts.ts`. Derive `<short>` from the conversation ID that
  `send` already makes.
- `refused` also returns true for `branch_exists`, `branch_invalid`,
  `branch_not_found`, `worktree_failed`, and `not_git`. `restore` navigates
  back with the same project and `worktree=1`, and shows the error next to
  the branch field.
- Tests beside the modules:
  - `conversation-start.test.ts` carries `worktree`.
  - A happy-dom test for `worktree-choice.tsx` checks that **Project folder**
    is the default, checks the default name and base, and checks that the
    choice is hidden for a folder project.

### Step 5: web, a conversation in a worktree

- `components/conversation-header.tsx`: a conversation with a `ready`
  worktree row shows a chip with a `GitBranch` icon and the git branch. Its
  popover shows the path, **Copy path**, and **Manage worktrees**, which opens
  Settings → Worktrees. A `removed` row shows **Worktree removed**, and a
  missing folder shows **Worktree folder not found**.
- `use-workspace.ts` / `disabledReason`: in either of those two states,
  sending is disabled with "This conversation's worktree was removed. Start a
  new conversation."
- `components/composer.tsx`: for an existing conversation, the read-only
  branch button shows the git branch of the **conversation folder**, from
  `ConversationFiles` status (`repo.branch`, already loaded for the Changes
  badge), instead of `useProjectGit(projectId)`. Today it shows the project
  checkout's branch, which is wrong for a worktree. Keep `useProjectGit` for
  the new-conversation draft.
- `components/conversation-sidebar.tsx`: worktree conversations show
  ` · <git branch>` after the project label.
- `components/delete-settled-conversations.tsx`: the description adds
  "Worktrees stay. Remove them in Settings → Worktrees."

### Step 6: Settings → Worktrees

- Add a **Worktrees** section to `components/settings-modal.tsx`'s list,
  after **Projects**, as `components/worktree-settings.tsx`.
- **The list.** Worktrees in `ready` state are grouped by project; worktrees
  of removed projects go under **Removed projects**. Each row shows:
  - the git branch and `displayPath`;
  - the conversation's title, or **Conversation deleted**. Titles come from
    the catalog list, or from `Conversations.get` for older rows;
    `conversation_not_found` means deleted;
  - the uncommitted changes and unique commits, from `Worktrees.status`,
    loaded when the section opens, then per row with a refresh;
  - **Folder not found** when the folder is missing.
- **Actions.**
  - **Open conversation**, unless the conversation was deleted.
  - **Copy path**.
  - **Remove…**, which opens an `AlertDialog` that:
    - says "N uncommitted changes will be lost" when there are any;
    - has an **Also delete branch `alex/…`** checkbox, checked by default
      only when `uniqueCommits === 0`. When checked with unique commits, it
      warns "K commits that no other branch has will be lost";
    - has a confirm button that reads **Remove worktree**, or **Discard
      changes and remove** when there are changes. It sends `confirmed` with
      the numbers shown;
    - on `worktree_changed`, shows the new numbers and asks again;
    - on `worktree_busy`, says "Stop the conversation first."
- **Empty state.** "No worktrees. Start a conversation in a new worktree from
  the new-conversation page."
- **Tests.** Extend the settings tests with happy-dom: the default of the
  branch checkbox, the discard wording, and the `worktree_changed` re-ask.

### Step 7: docs

- `docs/architecture.md`: a new section, "Worktrees give a conversation its
  own checkout". It covers:
  - the decisions above;
  - the narrowed rule about writing `.git`;
  - idempotent creation, rollback, and crash recovery;
  - removal only from Settings;
  - that conversation branches share the worktree;
  - the prompt section;
  - why `apply_changes` isn't offered.

  Also update the Files section's sentence about never writing `.git`. The
  deletion paragraph under "The server owns shared state" should say that
  worktrees stay.
- `docs/storage.md`: the inventory row.
- `docs/configuration.md`: `worktrees/<id>/<repo name>/` in Files in
  `ALEX_HOME`, and the context-file rule.
- `docs/roadmap.md`: once worktrees land, narrow item 5 to "Git branches"
  (branch selection), and change its path to
  `<ALEX_HOME>/worktrees/<id>/<repo name>`.

## Manual check

Following `docs/storage.md`:

1. Copy `~/.alex` to `/tmp/alex-check` and run it on port 3100.
2. Open old conversations, the sidebar, and settings.
3. Start a conversation in a worktree and have the agent commit.
4. Branch the conversation with `/tree`, and check that it uses the same
   folder.
5. Settle and delete the conversation, and check that the worktree is still
   in Settings as **Conversation deleted**.
6. Remove it with and without deleting its git branch.
7. Restart Alex in the middle of a create.

## Out of scope / later

- Switching branches in the main checkout, the other half of roadmap item 5.
- Starting a new conversation in an existing worktree, such as one whose
  conversation was deleted. The table already allows a worktree to outlive
  its conversation. Reuse would need a `worktreeId` on the catalog row
  instead of "same ID".
- Forks into worktrees (roadmap item 2).
- Setup hooks: copying ignored files, running an install.
- Merging or opening a PR from the worktree's git branch in the UI.
- Subagents in their own worktrees; roadmap item 3 can reuse
  `WorktreeData.create`.
