# Plan: Files and Changes

Status: implemented. It replaces the snapshot-based plan, whose history is in git
(`git log -- docs/plans/files-and-diffs.md`). `docs/architecture.md` describes
what Alex does now; where this plan disagrees, the architecture doc wins.

The owner browses the conversation's folder and reviews it the way VS Code's
source control view does: the uncommitted changes, the branch's commits, and
what each commit changed. Everything comes from plain, read-only git. Nothing
is attributed to a conversation, nothing is snapshotted, and the UI is designed
for phones first, one file at a time.

## Why the snapshot plan was replaced

- Files committed during a conversation kept showing their full diff, so the
  conversation view got noisier the more work was committed.
- Reviewing a commit wasn't possible.
- Attribution (which round touched which file) needed per-request snapshots,
  a private store, and rules that were hard to explain. Tool cards already show
  what the agent changed, step by step.

## Decisions

- **Plain git, read-only.** `git status`, `log`, `show`, `diff-tree`, and
  `cat-file`, run on the host through `runGit` with `GIT_OPTIONAL_LOCKS=0`, so
  Alex never writes the project's `.git`. No commit, stage, or discard actions
  yet.
- **Everything is scoped to the conversation folder.** Paths are relative to
  it, the status and the log are limited to it, and commit file lists use
  `--relative`.
- **Uncommitted** is the working tree against `HEAD`: staged and unstaged
  together, untracked files included. Committed work leaves the list.
- **No renames.** A rename shows as a deletion and an addition.
- **One file at a time.** Lists lead to a single file's diff, never a stacked
  view of many diffs.
- **Two header buttons:** Files and Changes. Changes shows a badge with the
  number of uncommitted files.

## Stored data

- `files_counted` (table) and `alex.files-round` (state) are removed with their
  code. Chord only reads declared tables and states, so the old rows sit unread
  in each worker's `store.sqlite` until the conversation is deleted. Both names
  are retired and are never reused.
- `snapshots.git/` and `snapshot.index` written by earlier commits stay in old
  worker folders, unread, until the conversation is deleted.

## Backend (`plugins/files`)

`FilesData` (worker-local) keeps the state below and the folder watcher.
`ConversationFiles` (remote, owner only) exposes it, with `watch: bool` as
before.

State:

- `repo: { branch: string | null; head: string | null } | null`, `null`
  outside a git repository.
- `changes: { path; status }[]`, at most 1,000, with `truncated: bool`.
  `status` is `added`, `modified`, `deleted`, `untracked`, or `conflicted`.
- `revision: int`, raised by every refresh, so open views reload.

Methods:

- `files()` lists the folder, as today.
- `read({ path })` reads a file from disk.
- `diff({ path, commit? })`: without `commit`, `HEAD` against disk; with it,
  the commit's first parent (or nothing, for a root commit) against the commit.
- `log({ skip, limit })` returns `{ commits, more }`: the branch's commits that
  touch the folder, newest first, with `hash`, `short`, `author`, `time`, and
  `subject`.
- `commit({ hash })` returns its `author`, `time`, `message`, and changed
  files, with `truncated`. An unknown commit fails with `commit_not_found`.

Sides stay `text`, `missing`, `binary` (with size), or `tooLarge` (over 1 MiB).

Refreshes run `git status --porcelain=v2 --branch --untracked-files=all
--no-renames` when the worker goes live, after every tool round (so the badge
follows the agent), and, while a panel watches, on folder, `HEAD`, and index
changes, debounced by 500 ms. A failed watcher falls back to five-second
polling.

## Web

Routes, each a panel beside the chat on desktop and a full page on phones:

| Route                           | View                           |
| ------------------------------- | ------------------------------ |
| `/c/<id>/files`                 | Searchable Pierre tree         |
| `/c/<id>/files/<path>`          | The file                       |
| `/c/<id>/changes`               | Branch, Uncommitted, Commits   |
| `/c/<id>/changes/<path>`        | The file's uncommitted diff    |
| `/c/<id>/commits/<hash>`        | The commit's message and files |
| `/c/<id>/commits/<hash>/<path>` | The file's diff in that commit |

- **Header:** a Files button (`FolderTree`) and a Changes button
  (`GitCompareArrows`) with the uncommitted count. Each opens its view, or
  closes the panel when it's already open.
- **Changes:** the branch name, an **Uncommitted** tree with git marks, then
  **Commits** (subject; short hash, author, and age), 50 at a time with **Load
  more**. A commit's files are a tree too.
- **A diff** is only the diff. Lists stay mounted under an open file, so Back
  keeps open folders and scroll.
- **Empty states:** **Not a git repository.**, **No uncommitted changes.**,
  **No commits.** Files works without git.

## Tests

- Backend (`test/files/`): `changes.test.ts` covers status kinds, diffs, an
  untouched `.git`, and a subfolder; `commits.test.ts` covers the watcher, a
  commit leaving Uncommitted, log paging, commit files and diffs, and a root
  commit; `views.test.ts` covers reads and path checks without git.
- Web: `routes.test.ts` covers route parsing and encoding.

## Commit

One commit, `refactor(files): git Changes view with commits; Files separate`.
The contract change breaks the web build until the web side lands, so backend
and web can't be split. The message says how stored data migrates (see
[Stored data](#stored-data)) and records the manual Chrome check.
