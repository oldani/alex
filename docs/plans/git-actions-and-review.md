# Git actions and review comments in the Files and Changes panels

Let the owner manage a conversation's working copy from the side panel and review the agent's work like a code
review:

1. Delete files from the Files view.
2. Revert (discard) changes from the Changes view.
3. Stage and unstage changes.
4. Commit.
5. Comment on lines of a diff or file, collect the comments, and send them to the agent from the composer.

This plan is written for an agent that implements it. Follow the phases in order, one commit per phase (Phase 6
is two commits). Each phase lists the files to change, the exact shapes, the tests, and the docs. Read
`AGENTS.md`, `docs/architecture.md`, and `docs/storage.md` first, and follow the
[commit checklist](#commit-checklist) for every commit.

## Decisions already made with the owner

Don't reopen these without asking.

- **Project previews get the same actions as conversations.** Before the first message, the Files and Changes
  panels act on the selected project's checkout: delete, stage, unstage, discard, commit, and review comments.
  The owner can commit or review without starting a conversation, and the first message can carry the review.
  The write methods are in the shared folder contract, so `FilesData`, `ProjectFolder`, `ConversationFiles`,
  and `ProjectFiles` all have them.
- **A preview's review comments live in the browser** for the page's lifetime, one list per project, like the
  new-conversation text (`NEW_DRAFT` in `composer-text.ts`, also page memory). They aren't stored on disk and
  don't follow the owner to other devices; the owner confirmed that losing them on reload is fine. Once a
  conversation exists, its comments are stored in its worker.
- **Comments on uncommitted lines warn before going to a new worktree.** A new worktree is a fresh copy made
  from its base branch, so it doesn't have the project checkout's uncommitted changes, and the agent can't find
  the lines those comments quote. When a preview's comment is on uncommitted lines and the destination is a new
  worktree, the composer shows a note (Phase 6b). Sending isn't blocked: the quotes still give the agent context.
  Comments on committed code, and conversations in the current checkout, show no note.
- **The owner can act while the agent works in the same checkout.** Nothing is locked for the length of a run.
  The agent edits files directly, which never conflicts with the panel's Git actions. The only conflict is two
  Git writes at the same instant (rule 2 of the write rules): the second one gets "Try again".
- **Deleting a file needs no confirmation.** It runs at once. Only files can be deleted, not folders.
- **The tree's row menu opens from its row button only**: Pierre's `triggerMode: "button"`, not right-click and
  not `"both"`.
- **There is no Conflicts section.** Conflicted files appear in the normal Changes list with their conflict
  mark. Stage works on them (that is how Git marks a conflict resolved); Discard refuses them.
- **The Staged section appears only while at least one file is staged.** With nothing staged, the view shows one
  Changes list, as today, and the commit button says Commit all.
- **Discard keeps a confirmation dialog** (row and Discard all). It throws away edits that may have no other
  copy. If the owner later asks for it to behave like delete, drop the dialog and its test.
- **No new `git` plugin now.** The Git code is reorganized inside the `files` plugin (see
  [Code layout](#code-layout)). Extract a `git` plugin later, when Git features go beyond the panels (branch
  switching, push and pull, pull requests). The reason: Git status and the Files tree share one folder watcher
  (`watchFolder` raises the `revision` that reloads both), and plugins can't import each other.
- **Review comments live in the `chat` plugin**, in a new persisted state beside the draft, not in a new plugin.
  `Chat.send` must clear the sent comments in the same call that admits the message (as it already does for the
  draft), so a retried or lost reply never sends them twice or drops them. A separate plugin couldn't do that.

## What exists today

Read these before you start:

- `apps/backend/plugins/files/`: `contract.ts`, `folder.ts` (`serveFolder`, `folderView`), `git.ts` (status, log,
  commit, blob reads), `paths.ts` (`validPath`, `checkedPath`, `diskSide`), `watch-folder.ts` (watcher and
  `refresh()`), `worker.ts` (`FilesData`, `ConversationFiles`), `server.ts` (`ProjectFolder`, `ProjectFiles`).
- `apps/web/src/features/files/`: `files-panel.tsx`, `changes.tsx`, `path-tree.tsx`, `diff-view.tsx`,
  `file-view.tsx`, `file-tree.tsx`, `use-folder-files.tsx`, `pierre.tsx`.
- `apps/web/src/lib/panel.ts`: panel views stored in history state, `readPanel`, `parentOf`.
- `apps/backend/plugins/chat/contract.ts` and `worker.ts`: `Chat.send`, the `alex.draft` state, `DraftData`.
- `apps/web/src/features/composer/outbox.ts`, `use-outbox.ts`, `apps/web/src/components/composer.tsx`.
- Tests: `apps/backend/test/files/*.test.ts`, with `#support/git.ts` (`gitRepo`, `directoryHash`) and
  `#support/files.ts` (`conversation(t, path, command, watch)`).

Facts the plan relies on:

- The files plugin only reads Git today. `git status --porcelain=v2` reports separate index (X) and work-tree (Y)
  letters, but `statusOf` in `git.ts` merges them into one `status`.
- `runGit` (from `@alex/app/v1/node`) sets `GIT_OPTIONAL_LOCKS=0` and accepts `input` for stdin and `timeoutMs`.
- The watcher already follows `.git/HEAD` and `.git/index`, so staging and committing refresh the panel.
- The test in `apps/backend/test/files/changes.test.ts` asserts that the agent's tool rounds never touch `.git`.
  It must keep passing: only explicit owner actions write to `.git`.
- `@pierre/trees` 1.0.0: `useFileTree({ composition: { contextMenu: { enabled, triggerMode, buttonVisibility } } })`
  and `<FileTree renderContextMenu={(item, context) => …} />`. `item` is `{ kind, name, path }`. `context` has
  `anchorElement`, `anchorRect`, and `close()`. A menu that renders in a portal must mark its root with
  `data-file-tree-context-menu-root="true"`.
- `@pierre/diffs` 1.6.4: `lineAnnotations`, `renderAnnotation`, `enableLineSelection`, `onLineSelectionEnd`,
  `selectedLines`, `enableGutterUtility`, `onGutterUtilityClick`. Use the `diffs` skill for details.
- **Review comments were built once and removed**: `6be4ca4` ("review comments sent with the next message")
  added them to the draft, and `f4a9c63` removed them. Draft v2 held comments; v3 is text-only again (see the
  `migrate` in `plugins/chat/worker.ts`). Don't touch the draft state. Its old UI code is a useful reference:
  `git show 6be4ca4:apps/web/src/features/files/review-surface.tsx` (also `review-context.tsx` and `review.ts`).

## Code layout

Inside `apps/backend/plugins/files/`, replace `git.ts` with:

| File                  | Contents                                                                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `git/run.ts`          | `git(cwd, args)`, `checked(cwd, args)`, `records(output)`, and `gitWrite(cwd, args, paths?)` (Phase 2)             |
| `git/read.ts`         | Everything in today's `git.ts`: `locate`, `status`, `log`, `resolveCommit`, `commit`, `blobSide`, plus `indexSide` |
| `git/write.ts`        | Stage, unstage, discard, commit, and later hunks (Phases 3 to 7)                                                   |
| `folder.ts`           | Unchanged role: `serveFolder` (read members) and `folderView`                                                      |
| `writes.ts` (Phase 2) | `folderWrites(folder)`: the write members, added to `serveFolder`'s members for conversations and previews         |

Keep the Git helpers in the plugin. Don't add them to `@alex/app/v1/node`: `AGENTS.md` keeps `src/` for host
wiring. They move with the code if a `git` plugin is extracted later.

## Shared rules for every write method

Apply these in `writes.ts` and `git/write.ts`:

1. **Owner only.** The write methods are members of every folder object (`FilesData` in the worker,
   `ProjectFolder` on the server) and of the owner variants of `ConversationFiles` and `ProjectFiles`, which
   forward them with `ownerMethods`.
2. **Don't lock anything for longer than one Git command.** Git lets one process at a time write its index, and
   holds `index.lock` only for the few milliseconds a command runs. Writers that can meet in one checkout: the
   panel in a preview (server process), the panel in a conversation without a worktree (worker process), the
   agent running `git` in its tools, and the owner's terminal. Alex's queue (rule 7) orders writes within one
   process only. When two writes start at the same instant, Git refuses the second, and Alex reports `git_busy`
   (rule 8) so the owner can try again. Don't add retries, waits, or locks that span a run.
3. **Validate every path** with `checkedPath(cwd, path)` from `paths.ts`. It rejects absolute paths, `..`, `.git`
   segments, backslashes, NUL, and symlinks that leave the folder. Lists take
   `arr(path, { minItems: 1, maxItems: 1000 })`.
4. **The server classifies.** The client sends only paths. Each method reads `git status` for those paths and
   decides what to do. It never trusts a status from the client.
5. **Literal paths through stdin.** Every Git write runs with `--literal-pathspecs` (a global option, before the
   subcommand) and passes paths as `--pathspec-from-file=- --pathspec-file-nul` with `input: paths.join("\0")`.
   Commands that don't support `--pathspec-from-file` (`git rm`) get `--` followed by the paths in argv,
   with `--literal-pathspecs`; batch them in groups of 200.
6. **Paths are relative to the folder.** Run Git with `cwd` set to the folder being served (the conversation's folder or the
   project path), so a conversation in a subfolder works.
7. **One write at a time per folder.** Add `write<T>(fn: () => Promise<T>): Promise<T>` to the object that
   `watchFolder` returns. It chains each call on the previous one's promise (a failure doesn't break the chain),
   runs `fn`, then `await refresh()` (not `refreshQuietly`) before it resolves. This way the method's reply comes
   after the new `changes` state, which `useOptimisticCall` needs.
8. **Map Git failures to domain errors** in `gitWrite`:
   - stderr contains `index.lock` → `domainError("git_busy", "Another Git process is running in this folder. Try again.")`
   - any other non-zero exit → `new Error(stderr.trim() || "git failed")`
9. **Writes are allowed while the agent runs.** The agent's file edits don't touch Git, so they never block the
   panel. The agent can still change a file the owner just discarded or deleted. The discard dialog says so
   (Phase 4).

Add every new code to the `ErrorCode` union in `apps/backend/src/app/v1/index.ts` in the phase that first uses it.

---

## Phase 1: Staged and unstaged parts of each change

Foundation only. No visible action yet.

### Backend

`plugins/files/contract.ts`:

```ts
const stagedKind = oneOf(["added", "modified", "deleted"]);
const unstagedKind = oneOf(["added", "modified", "deleted", "untracked"]);
/** An uncommitted change: its combined status (marks, counts), and its index and work-tree parts. */
export const workingChange = obj({
  path: str(),
  status: oneOf(["added", "modified", "deleted", "untracked", "conflicted"]),
  /** HEAD → index; null when the index matches HEAD. */
  staged: nullable(stagedKind),
  /** Index → disk; null when the disk matches the index. */
  unstaged: nullable(unstagedKind),
});
export type WorkingChange = Static<typeof workingChange>;
export const stage = oneOf(["staged", "unstaged"]);
export type Stage = Static<typeof stage>;
```

- State `changes` becomes `arr(workingChange)`. Keep `change` for `commitDetail.files`.
- `diff` input becomes `obj({ path, commit: opt(hash), stage: opt(stage) })`. Passing both `commit` and `stage`
  throws `invalid("args", "Pass either commit or stage")`.
- Bump `FilesData` 2→3, `ConversationFiles` 2→3, `ProjectFolder` 1→2, `ProjectFiles` 1→2. These are wire
  versions; nothing is stored, so no migration.

`plugins/files/git/read.ts`:

- Parse `1 XY …` records into `staged` from X and `unstaged` from Y: `.` → `null`, `A` → `"added"`,
  `D` → `"deleted"`, `M` or `T` → `"modified"`. (`--no-renames` rules out `R` and `C`.) Keep today's `statusOf`
  for `status`.
- `? path` → `{ status: "untracked", staged: null, unstaged: "untracked" }`.
- `u …` → `{ status: "conflicted", staged: null, unstaged: null }`.
- Add `indexSide(cwd, path)`: like `blobSide`, but with the object name `:./${path}` (the index entry, relative
  to the folder). Missing → `{ kind: "missing" }`.

`plugins/files/folder.ts`, `diff`:

| `stage`    | old side                 | new side           |
| ---------- | ------------------------ | ------------------ |
| none       | `blobSide(HEAD)` (today) | `diskSide` (today) |
| `staged`   | `blobSide(HEAD)`         | `indexSide`        |
| `unstaged` | `indexSide`              | `diskSide`         |

An untracked file has no index entry, so its `unstaged` diff is missing → disk, which is correct.

Move today's `git.ts` into `git/run.ts` and `git/read.ts` as described in [Code layout](#code-layout), and update
imports in `folder.ts` and `watch-folder.ts`.

### Web

- `apps/web/src/lib/panel.ts`: the changes view becomes `{ view: "changes"; path?: string; stage?: Stage }`.
  `readPanel` accepts `stage` only when it is `"staged"` or `"unstaged"`, and only on `view: "changes"`. History
  entries from older builds have no `stage` and keep working.
- `use-folder-files.tsx`: `changes` is `WorkingChange[]`. `queries.diff(path, commit?, stage?)` uses the key
  `diff:${stage ?? "head"}:${path}` for uncommitted diffs. Keep `diff@${commit}:${path}` for commits.
- `files-panel.tsx`: pass `stage` to `DiffView`, and include it in the `DiffView` key.
- `diff-view.tsx`: accept `stage` and pass it to the query.
- `path-tree.tsx` keeps taking `{ path, status }`: `WorkingChange` fits.

### Tests

- `apps/backend/test/files/changes.test.ts`, first test: update the expected `changes` to the new shape (for
  example `{ path: "a.txt", status: "modified", staged: null, unstaged: "modified" }`). Add
  `assert.equal((await files.diff({ path: "a.txt", stage: "unstaged" }, ctx)).new.kind, "text")`. The `.git`
  hash assertion stays.
- `apps/web/src/lib/panel-navigation.test.tsx`: `readPanel` keeps a valid `stage` and drops an invalid one.

### Docs

None (no behavior change yet).

**Commit:** `refactor(files): report staged and unstaged parts of each change`

---

## Phase 2: Delete a file from the Files view

### Backend

`contract.ts`:

```ts
/** The owner's actions on a folder: a conversation's, or a previewed project checkout. */
const writes = {
  /** Deletes one file from disk. A missing file is already deleted. Folders are refused. */
  remove: method(obj({ path })),
};
```

- Spread `writes` into `methods`, so `folder` (`FilesData`, `ProjectFolder`) and both owner variants
  (`ConversationFiles`, `ProjectFiles`) get them. Later phases add their methods to `writes`.
- Bump all four versions again only if Phase 1 is already on `main`. Versions never go down, and an already
  released version must not change shape.

`writes.ts` → `folderWrites(folder: () => WatchedFolder)` returns `{ remove }`:

```ts
remove: ({ path }, _ctx) => folder().write(async () => {
  const target = await checkedPath(folder().cwd, path);
  const info = await stat(target).catch(missingIsNull); // ENOENT/ENOTDIR → null
  if (!info) return null;
  if (info.isDirectory()) throw invalid("args", "Only files can be deleted");
  await rm(target);
  return null;
}),
```

- `rm` removes a symlink itself, not its target. `checkedPath` has already refused links that leave the folder.
- Disk only: no `git rm`. A deleted tracked file then shows in Changes as deleted, and Discard restores it.

`folder.ts`:

- `serveFolder` returns `members: { ...readMembers, ...folderWrites(() => native.value) }`. The worker's
  `FilesData` and the server's `ProjectFolder` both use it, so neither facet changes.
- `folderView` forwards the writes: add them to its `ownerMethods(data, [...])` list. Keep the names in one
  `WRITE_METHODS` constant in `writes.ts`, and add each later phase's method there.

### Web

`use-folder-files.tsx`:

- Add `actions`, for conversations and previews alike. Each action calls the ref's method with
  `BACKGROUND_CONTEXT` and throws "Files are still loading" without a ref, like `query`:
  `remove(path)` (later phases add `stage(paths)`, `unstage(paths)`, `discard(paths, scope)`,
  `commit(message, all)`).

`path-tree.tsx`:

- New optional prop `menu?: (item: { kind: "file" | "directory"; path: string }) => MenuItem[]`, where
  `MenuItem = { label: string; onSelect: () => void; destructive?: boolean }`.
- When `menu` is given, pass
  `composition: { contextMenu: { enabled: true, triggerMode: "button", buttonVisibility } }` to `useFileTree`,
  where `buttonVisibility` is `"always"` on touch (`useIsMobile()` or `matchMedia("(pointer: coarse)")`) and
  `"when-needed"` otherwise. The row button must be at least 44px on touch.
- Render `renderContextMenu` with the shadcn `DropdownMenu` (`components/ui/dropdown-menu.tsx`): open while the
  tree reports a menu, anchored to `context.anchorElement`. Put `data-file-tree-context-menu-root="true"` on the
  portaled content, call `context.close()` when it closes, and run `onSelect` after closing. An item list that
  `menu` returns empty means no button for that row.

`file-tree.tsx`: pass `menu`:

- file rows: **Delete** (destructive), **Copy path** (`navigator.clipboard.writeText(path)`)
- folder rows: **Copy path** only

**Delete** calls `actions.remove(path)` with no dialog. On failure, show the error in a dismissible
`role="alert"` bar at the top of the tree, styled like `Stale` in `changes.tsx`. Name it `ActionError` and export
it from `changes.tsx` for later phases.

`files-panel.tsx`: when `panel.view === "files" && panel.path`, show a ghost icon button
(`Trash2`, `aria-label="Delete file"`) in the header before the close button. It deletes the file and then calls
`leave({ view: "files" })`.

### Tests

New file `apps/backend/test/files/actions.test.ts`, test
`"the owner deletes, stages, unstages, discards, and commits in a conversation's folder"`. In this phase it
covers only deletion; later phases extend the same test.

- Use `gitRepo()` and `conversation(t, repo.path, "printf 'u\\n' > u.txt")`.
- `remove({ path: "a.txt" })` (tracked) → `changes` contains `a.txt` deleted.
- `remove({ path: "u.txt" })` (untracked) → it disappears from `changes`.
- Removing a folder rejects with Chord `invalid`.
- Removing a missing file resolves.

Extend `apps/backend/test/files/views.test.ts`, test `"files and bounded reads work without git, with path and
symlink boundaries"`: `remove` refuses `.git/config`, `../x`, `/etc/hosts`, and a symlink that points outside the
folder (it reuses that test's symlink). Name the security boundary in the assertion messages.

Extend `apps/backend/test/files/project.test.ts`, test `"a draft can browse its project's files, changes, and
commits before creating a conversation"`: `remove` a tracked file through the `ProjectFiles` ref, and its
`changes` shows it deleted. No conversation or worker starts.

### Docs

`docs/architecture.md`, the worktrees paragraph: replace "The `files` plugin reads Git state without writing to
`.git` or attributing changes to the agent." with text saying that it reads Git state, writes to the folder or
`.git` only when the owner acts in the panel, never during the agent's tool rounds, and that a preview acts on
the project checkout before the first message. Also update "Before the first message, the Files and Changes
panels preview the selected project's existing checkout" to say they can change it too.

**Commit:** `feat(files): delete files from the Files panel`

---

## Phase 3: Stage and unstage

### Backend

`contract.ts` `writes` gains:

```ts
stage: method(obj({ paths: arr(path, { minItems: 1, maxItems: 1000 }) })),
unstage: method(obj({ paths: arr(path, { minItems: 1, maxItems: 1000 }) })),
```

`git/write.ts`:

- `stage(cwd, paths)`: `git --literal-pathspecs add -A --pathspec-from-file=- --pathspec-file-nul`. `-A` also
  stages deletions. A conflicted path becomes resolved, which is intended.
- `unstage(cwd, paths, hasHead)`:
  - with a HEAD: `git --literal-pathspecs restore --staged --pathspec-from-file=- --pathspec-file-nul`
  - before the first commit (`repo.head === null`): `git --literal-pathspecs rm --cached -r --quiet -- <paths>`

Validate each path with `checkedPath` before running Git. Add `git_busy` to `ErrorCode`.

### Web

`changes.tsx`, `ChangesView`, in this order:

1. The branch line (unchanged).
2. **Staged (n)**, rendered only when some change has `staged !== null`. Header button: **Unstage all**. Tree of
   those paths. Rows open `{ view: "changes", path, stage: "staged" }`.
3. **Changes (n)**: every change with `unstaged !== null` or `status === "conflicted"`. Header button
   **Stage all** (Phase 4 adds Discard all…). When there are no changes at all, show "No uncommitted changes."
   Rows open `{ view: "changes", path, stage: "unstaged" }`.
4. **Commits** (unchanged).

A file with both staged and unstaged edits appears in both sections. `ChangeTree` gets `stage` and `menu`
props. Each section has its own tree memory key (`${data.key}:staged` and `${data.key}:changes`).

Row menus:

- Staged rows: **Unstage**, **Copy path**
- Changes rows: **Stage**, **Copy path**
- Folder rows: **Stage folder** or **Unstage folder**. These send the changed paths under that folder from the
  same section, never the folder path itself.

Header buttons in `files-panel.tsx` for `panel.view === "changes" && panel.path && panel.stage`:
**Stage** when `stage === "unstaged"`, **Unstage** when `stage === "staged"`. After the action, if the file no
longer has that part, go back with `leave({ view: "changes" })`.

Instant feedback: in `ChangesView`, wrap `data.changes` with `useOptimisticCall`. The guess is
`{ paths, to: "staged" | "unstaged" }`. Its `apply` moves the parts: staging sets `staged` to `unstaged` mapped
(`untracked` → `added`) and `unstaged` to null; unstaging does the reverse. On error, show `ActionError`.

### Tests

Extend `actions.test.ts`:

- stage a modified file → `staged: "modified", unstaged: null`
- edit it again on disk → both parts set; the `staged` and `unstaged` diffs differ
- unstage → `staged: null`
- stage a deletion and an untracked file; unstage them again
- a path with glob characters (`*.txt` as a literal file name) stages only that file

Before the first commit, unstaging works: use a fresh `git init` folder in the same test, or a second test only
if it can't fit.

### Docs

`docs/architecture.md`: a sentence on the Changes panel's Staged and Changes lists, and that the Staged list
appears only while something is staged.

**Commit:** `feat(files): stage and unstage changes from the Changes panel`

---

## Phase 4: Discard (revert) changes

### Backend

`contract.ts` `writes` gains:

```ts
/** `unstaged`: back to the index. `all`: back to HEAD. Untracked files are deleted. Conflicted paths are refused. */
discard: method(obj({
  paths: arr(path, { minItems: 1, maxItems: 1000 }),
  scope: oneOf(["unstaged", "all"]),
})),
```

`git/write.ts` `discard(cwd, paths, scope)`. Read the current `status` for these paths, then for each path:

| Path state                      | `unstaged`                | `all`                                             |
| ------------------------------- | ------------------------- | ------------------------------------------------- |
| conflicted                      | refuse the whole call     | refuse the whole call                             |
| untracked                       | `rm` the file from disk   | `rm` the file from disk                           |
| untracked folder (nested repo)  | refuse                    | refuse                                            |
| `staged === "added"`            | skip (the index keeps it) | `git rm --cached --quiet --`, then `rm` from disk |
| tracked, `unstaged !== null`    | `git restore --worktree`  | `git restore --source=HEAD --staged --worktree`   |
| tracked, only `staged !== null` | skip                      | `git restore --source=HEAD --staged --worktree`   |
| not changed                     | skip                      | skip                                              |

- Refusals throw `invalid("args", "Resolve conflicts before discarding: <path>")` or
  `invalid("args", "Can't discard a folder: <path>")` before anything changes.
- Group the paths by command and run each command once, through `folder.write`.

### Web

- A Changes section header button **Discard all…** (`scope: "unstaged"`, every path in the section).
- Changes rows menu: **Discard…** (`scope: "unstaged"`). Conflicted rows don't show it.
- Staged rows menu: **Discard…** (`scope: "all"`).
- Diff header: **Discard…** for both stages, with the matching scope.

New component `DiscardDialog` in `apps/web/src/features/files/discard-dialog.tsx`, using `AlertDialog`:

- Title: `Discard changes to <name>?`, or `Discard changes to N files?`
- Body: "This can't be undone." Add "N untracked files will be deleted." when that applies, and "Alex is working
  and may still edit these files." when the conversation is running.
- Buttons: **Cancel** (default focus), **Discard** (destructive).

No optimistic update. Wait for the reply, which comes after the refresh.

### Tests

- Extend `actions.test.ts`:
  - discard `unstaged` restores a modified file to the index version and keeps its staged part
  - discard `all` on a staged new file removes it from the index and disk
  - discard on an untracked file deletes it
  - discard on a conflicted path is refused (create the conflict with two branches and `git merge`)
- Web: `discard-dialog.test.tsx` (happy-dom). Discard runs only after confirming: Cancel calls nothing, Discard
  calls `discard` once.

### Docs

`docs/architecture.md`: one sentence on Discard: what each scope restores, and that untracked files are deleted.

**Commit:** `feat(files): discard changes from the Changes panel`

---

## Phase 5: Commit

### Backend

`contract.ts` `writes` gains:

```ts
/** Named apart from `commit`, which reads one. `all`: stage every change in the folder first. */
createCommit: method(
  obj({ message: str({ min: 1, max: 100_000, pattern: "\\S" }), all: opt(bool()) }),
  obj({ hash }),
),
```

`git/write.ts` `createCommit(cwd, message, all)`, in one `folder.write`:

1. If `all`: `git add -A -- .` (only this folder).
2. Refuse if files outside the folder are staged. Compare `git diff --cached --name-only -z --relative` with
   `git diff --cached --name-only -z` (counts). If they differ →
   `domainError("commit_failed", "Files outside this conversation's folder are staged. Commit them from a terminal.")`.
3. `git diff --cached --quiet`, exit 0 → `domainError("nothing_to_commit", "Stage changes to commit")`.
4. `git commit -F - --cleanup=strip` with `input: message` and `timeoutMs: 120_000` (hooks can be slow).
   - stderr matches `/Please tell me who you are|Author identity unknown|empty ident/` →
     `domainError("git_identity_missing", "Set your Git name and email to commit")`
   - any other failure → `domainError("commit_failed", <last 4,000 characters of stderr>)`
5. `git rev-parse HEAD` → `{ hash }`.

Add `nothing_to_commit`, `git_identity_missing`, and `commit_failed` to `ErrorCode`.

### Web

`changes.tsx`, a `CommitBox` above the Staged section, shown when there is at least one change:

- `Textarea` (`components/ui/textarea.tsx`), `aria-label="Commit message"`, placeholder `Commit message`.
- A **Commit** button when something is staged, otherwise **Commit all** (`all: true`). It is disabled while the
  message is blank or a commit is running, and shows a `Spinner` while pending.
- ⌘Enter or Ctrl+Enter submits.
- Keep the unsent message per folder in a module `Map` keyed by `data.key`, like `commitPages`, so closing the
  panel doesn't lose it. Clear it on success.
- On success: `role="status"` text `Committed <first 7 of hash>` under the box, until the next action. The
  Commits list refreshes through `revision`.
- On error: `role="alert"` text under the box with the error message.

### Tests

Extend `actions.test.ts`:

- commit with nothing staged → `nothing_to_commit`
- `createCommit({ message: "Two", all: true })` → `changes` empty, `log` has the new subject first, the returned
  hash equals `repo.head`
- missing identity: run with `HOME` pointing to an empty temporary folder and `GIT_CONFIG_NOSYSTEM=1`, or unset
  `user.name` in the repo's config if the fixture sets it there → `git_identity_missing`

Extend the preview test in `project.test.ts` (the one Phase 2 extended): after the `remove`, `createCommit` with
`all: true` through the `ProjectFiles` ref, and the project's `log` shows the commit.

### Docs

`docs/architecture.md`: one sentence on committing from the Changes panel.

**Commit:** `feat(files): commit from the Changes panel`

---

## Phase 6a: Review comments: storage and annotations

### Backend (`plugins/chat`)

`contract.ts`:

```ts
const commentId = str({
  pattern:
    "^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
});
export const reviewComment = obj({
  id: commentId,
  path: str({ min: 1, max: 4096 }),
  /** Where the lines were read: a file on disk, an uncommitted diff, or a commit's diff. */
  view: oneOf(["file", "diff"]),
  stage: nullable(oneOf(["staged", "unstaged"])),
  commit: nullable(str({ pattern: "^[0-9a-f]{7,64}$" })),
  /** `deletions`: lines on the old side of a diff. Files use `additions`. */
  side: oneOf(["additions", "deletions"]),
  start: int({ min: 1 }),
  end: int({ min: 1 }),
  /** The commented lines as they were, to find them again and to send. */
  quote: str({ max: 8000 }),
  /** Empty: a citation, sent as context without a remark. */
  text: str({ max: 4000 }),
  createdAt: int({ min: 0 }),
});
export type ReviewComment = Static<typeof reviewComment>;
export const reviewSchema = obj({
  comments: arr(reviewComment, { maxItems: 200 }),
});
```

- `Chat` and `ChatData` state gain `review: reviewSchema`. Methods gain:
  - `addComment: method(reviewComment)`
  - `updateComment: method(obj({ id: commentId, text: str({ max: 4000 }) }))`
  - `removeComment: method(obj({ id: commentId }))`
- `send` input gains `review: opt(arr(commentId, { maxItems: 200 }))`.
- Bump `Chat` 1→2 and `ChatData` 1→2.
- New local object, served by the worker:

  ```ts
  export const ReviewData = local("alex.chat-review", {
    version: 1,
    params: {},
    members: {
      review: reviewSchema,
      add: method(reviewComment),
      update: method(obj({ id: commentId, text: str({ max: 4000 }) })),
      remove: method(obj({ id: commentId })),
      /** Removes the comments a sent message carried. */
      clearSent: method(obj({ ids: arr(commentId, { maxItems: 200 }) })),
    },
  });
  ```

`worker.ts`:

- Define the state like `Draft`:

  ```ts
  const Review = defineState("alex.review", {
    schema: reviewSchema,
    version: 1,
    migrate: (_old, from) => {
      throw new Error(`Cannot migrate review from version ${from}`);
    },
    persist: true,
    initial: () => ({ comments: [] }),
    checkpointWhen: () => true,
  });
  ```

- `add` refuses a 201st comment with `invalid("args", "At most 200 comments")`, and replaces a comment with the
  same `id` (a retried add). `update` and `remove` ignore unknown IDs.
- `ChatData` exposes `review` and forwards the three comment methods to `ReviewData`.
- In `send`, after `drafts.clearSent(...)` and only when `fresh`, run
  `if (input.review?.length) await reviews.clearSent({ ids: input.review }, ctx)`.

### Web

`apps/web/src/features/conversations/use-conversation.ts`: in `createReplica`, follow `chat.review` into replica
state as `review`, next to `draft`.

`apps/web/src/features/files/review.ts` (pure, unit tested):

- `commentLocation(c)` → `path:start` or `path:start-end`.
- `anchor(c, text): { start: number; end: number } | null`. If `quote` is at `start..end` of `text`, return it.
  Otherwise find every place `quote` appears, as whole lines, and return the one closest to `start`. If there is
  none, return `null` (outdated). Comments on a `commit` never move.
- `reviewMessage(typed: string, comments: ReviewComment[]): string`. See the [format](#review-message-format).

`apps/web/src/features/files/preview-review.ts`: a preview's comments, in page memory, one list per project ID.
Build it like `composer-text.ts` (a `Map` with listeners, writable from outside React): `previewComments(project)`,
`setPreviewComments(project, comments)`, `usePreviewComments(project)`, and `restorePreviewComments(project,
comments)`, which puts sent comments back in front of the current ones when a creation is refused. Keep at most
200 per project, like the server.

`apps/web/src/features/files/review-context.tsx`: `ReviewProvider` and `useReview()`. The provider takes a source:

- `{ kind: "conversation", replica }`: comments from `replica` state `review`. `add`, `update`, and `remove` call
  `replica.chat` methods with `BACKGROUND_CONTEXT`.
- `{ kind: "project", id }`: comments from `usePreviewComments(id)`. `add`, `update`, and `remove` change that
  list at once.

`useReview()` returns `{ comments, add, update, remove }`, or `null` outside a provider. Wrap the conversation
view and `FilesPanel` in `ReviewProvider`:

- `apps/web/src/pages/conversation-page.tsx`: the conversation source.
- `apps/web/src/pages/new-conversation-page.tsx`: the project source, for `ws.preview.id` (the project the
  panel previews). With no project selected, no provider.

`diff-view.tsx` and `file-view.tsx`, when `useReview()` is not null:

- Options `enableLineSelection: true` and `enableGutterUtility: true`.
- The gutter button (`onGutterUtilityClick(range)`) or the end of a selection (`onLineSelectionEnd(range)`) opens
  a draft annotation at the range's last line: a `Textarea` and the buttons **Comment**, **Cite** (saves with an
  empty `text`), and **Cancel**. Escape cancels; ⌘Enter or Ctrl+Enter comments.
- Saving calls `add` with `id: uuidv7()` (from `@/lib/ids`), the quote from the shown side's text (the `old`
  side for `deletions`), and `view`, `stage`, and `commit` taken from the panel.
- Show saved comments matching this `path`, `view`, `stage`, and `commit` as `lineAnnotations` at `anchor(...)`.
  Each annotation shows its text (or "Cited"), and **Edit** and **Delete** buttons. An outdated comment
  (`anchor` returns `null`) shows in a list above the code with an "Outdated" badge and its quote.
- Use `useOptimisticCall` over `comments` for add, update, and remove (conversations only; preview comments
  change at once).

Copy the interaction details from `git show 6be4ca4:apps/web/src/features/files/review-surface.tsx`, adjusted to
this contract.

### Tests

- Backend: extend `apps/backend/test/chat/chat.test.ts`, test `"the draft is shared between devices and sending
  clears it"`: add two comments, restart (the fixture's `restart(resume)` in `#support/workers.ts`), check that
  both remain, then
  `send` with `review: [first.id]` and check that only the second remains. Retry the same `requestId` and check
  that nothing else is cleared.
- Web: `review.test.ts` for `anchor`: unchanged, moved down by inserted lines, outdated, nearest of two matches,
  and a commit comment that never moves.

### Docs

- `docs/storage.md`: add the row
  `` `alex.chat-review` state `alex.review` (v1), worker | Persisted Chord state | `plugins/chat/worker.ts` ``
  to the inventory.
- `docs/architecture.md`: a short "Review comments" paragraph: a conversation's comments are stored in its
  worker and follow the owner between devices; a preview's stay in the page, like the new-conversation text.

The commit message must say: "Stored data: adds persisted state `alex.review` v1 (new, empty by default); no
existing data changes."

**Commit:** `feat(chat): review comments on diffs and files`

## Phase 6b: Send a review from the composer

### Web

`composer.tsx`:

- Above the `InputGroup`, a tray (`role="list"`, `aria-label="Review comments"`) built from
  `components/ui/attachment.tsx`, with one chip per comment: `commentLocation(c)`, then the text cut to 60
  characters, or "Cited". Each chip has a remove button (`aria-label="Remove comment on <location>"`). Clicking a
  chip opens the panel at its source with `usePanel().open(...)`:
  - `file` → `{ view: "files", path }`
  - `diff` with a commit → `{ view: "commit", hash, path }`
  - `diff` otherwise → `{ view: "changes", path, stage }`
- Send is enabled when `draft.trim()` is not empty **or** there is at least one comment. Placeholder while
  comments exist and the draft is empty: `Add a note to your review (optional)`.
- `send` passes `{ text: draft, review: comments }` to `submit`. The `submit` signature becomes
  `(text: string, mode: SendMode, review?: readonly ReviewComment[]) => Promise<boolean>`. Update its callers.

`apps/web/src/features/composer/outbox.ts`:

- `Outgoing` gains `review?: readonly string[]` (comment IDs) and `typed?: string` (what the owner typed). `text`
  stays the full message sent.
- `use-outbox.ts`: `chat.send({ content: message.text, requestId, whenBusy, ...(message.review ? { review: message.review } : {}) })`.
  `restore` puts back `message.typed ?? message.text`. The comments are still in `review` state, because the
  server didn't clear them.

The page that builds `Outgoing` (follow `submit` from `composer.tsx`) sets
`text: reviewMessage(typed, comments)`, `typed`, and `review: comments.map((c) => c.id)`.

The first message of a new conversation (`apps/web/src/features/conversations/use-workspace.ts`, where
`conversationStarts.add` is called):

- Builds `message` the same way: `text: reviewMessage(typed, comments)` and `typed`. Don't set `review`: the
  comments aren't on the server.
- `Start` (in `conversation-start.ts`) gains `review?: { project: string; comments: readonly ReviewComment[] }`.
- On send, clear the project's preview comments with `setPreviewComments(project, [])`, just as the
  new-conversation text is cleared.
- Export `restoreStartDraft(start)` from `conversation-start.ts`. It puts back `start.message.typed ??
  start.message.text` (not the full message) with `restoreComposerText(NEW_DRAFT, ...)`, and calls
  `restorePreviewComments(start.review.project, start.review.comments)` when `start.review` is set.
  `restore(start, error)` in `use-conversation-starts.ts` calls it before showing the error.

In the new-conversation composer, show a muted line under the tray when the destination is a new worktree and at
least one comment is on uncommitted lines. A comment is on uncommitted lines when it is on an uncommitted diff
(`view: "diff"` and `commit: null`), or on a file view (`view: "file"`) of a path that is in the preview's
`changes`. The line reads: `Some comments are on uncommitted changes. The new worktree starts from <base> and
won't have them.` Sending isn't blocked. Comments on commits, and comments sent to the current checkout, never
show it. Put the check in `review.ts` as `onUncommitted(comments, changes)`, and cover it in `review.test.ts`.

### Review message format

````text
<typed text, if any>

<review>
Review comments on files in this folder. Address each one; a comment without a note is context.

1. src/files/git.ts:40-44 (uncommitted, staged)
```ts
<quote, as it was>
```
Use literal pathspecs here.

2. src/a.ts:3 (commit abc1234, removed lines)
```
<quote>
```
</review>
````

- Order by `path`, then `start`.
- The location suffix is `(file)`, `(uncommitted)`, `(uncommitted, staged)`, or `(commit <7 chars>)`. Add
  `, removed lines` for `side: "deletions"` and `, outdated` when `anchor` returns null.
- The fence language comes from the file extension (`ts`, `tsx`, `js`, `py`, `md`, …), with no language when it
  is unknown. The fence uses one more backtick than the longest run of backticks in the quote, and at least
  three.

### Transcript

`apps/web/src/components/conversation-view.tsx`, in the user message case: if the text has a `<review>…</review>`
block, show the text before it as usual and the block as a `Collapsible` titled `Review · N comments`, with each
comment as location, quote, and note. Older messages have no block and are unaffected. Keep the parsing in
`review.ts` (`splitReview(text)`).

### Tests

- `review.test.ts`: `reviewMessage` (order, suffixes, fence length with a quote containing ` ``` `, typed text
  first) and `splitReview` round trip.
- `conversation-start.test.ts`: `restoreStartDraft` puts back the typed text (not the review block) and the
  preview comments, ahead of comments added since. Losing a review on a refused creation would lose the owner's
  work.

### Docs

`docs/architecture.md`, the "Review comments" paragraph: they are sent as a `<review>` block in the message, and
are cleared when the server admits it.

**Commit:** `feat(web): send review comments from the composer`

---

## Phase 7 (optional): Stage, unstage, or discard one hunk

Do this only after Phases 1 to 6 ship and the owner asks for it.

- `diff` with `stage` also returns `patch: str()`: `git diff [--cached] --no-color --no-ext-diff --no-renames -U3 -- <path>`
  (literal pathspecs; `-U3` is three lines of context). `DiffView` renders staged and unstaged diffs with
  `PatchDiff` from that patch, so its hunks match Git's.
- `writes` gains
  `hunk: method(obj({ path, stage, action: oneOf(["stage", "unstage", "discard"]), index: int({ min: 0 }), text: str({ max: 1_000_000 }) }))`.
  Allowed pairs: `unstaged`+`stage`, `unstaged`+`discard`, and `staged`+`unstage`; any other pair → `invalid`.
- The server regenerates the patch and takes hunk `index`. If its text (`@@` header and body) isn't exactly
  `text` → `domainError("hunk_outdated", "The file changed. Review the diff again.")`.
- Otherwise it builds a patch from the file header and that hunk and runs `git apply --cached` (stage),
  `git apply --cached -R` (unstage), or `git apply -R` (discard), with the patch on stdin.
- The UI shows **Stage**, **Unstage**, or **Discard** buttons on each hunk separator. Discard uses the Phase 4
  dialog.
- Tests: extend `actions.test.ts` (stage one of two hunks; `hunk_outdated` after an edit). Add `hunk_outdated` to
  `ErrorCode`.

**Commit:** `feat(files): stage and discard single hunks`

---

## Out of scope

- Telling the agent what the owner did in the panel (for example "You reverted `a.ts`"). A likely follow-up, but
  not part of this plan.
- Amend, commit messages written by Alex, push and pull, and branch switching. These are the trigger for a
  separate `git` plugin.
- Deleting folders, renaming or moving files, and undoing a delete.
- Replies from the agent on comments and resolved threads.

## Commit checklist

For every commit, in this order:

1. Update the doc named in the phase.
2. `npm run format`
3. `npm run format:check`, `npm run typecheck`, `npm test`, `npm run build`. All must pass. Don't skip, weaken,
   or move tests.
4. Commit on `main` with the phase's message. Phase 6a's message also says how stored data migrates.
5. Delete this plan in the commit that finishes the last phase you implement, and move anything still relevant
   into `docs/architecture.md`.
