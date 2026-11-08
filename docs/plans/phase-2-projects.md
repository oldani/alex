# Phase 2: Projects

Goal: a user adds real folders from their disk as projects (git or not),
sees branch and status for git projects, and every tool call runs in a
pi-env `LocalExecutionEnv`. Conversations without a project get a scratch
folder. The folder browser and project picker use the real API.

Depends on: Phase 0. Can run in parallel with Phase 1.

## Scope

In:

- `projects` table and API.
- Real folder browser API (directories only).
- Git detection, current branch, branches, dirty state.
- Shared pi-env daemon connection and the `env` factory.
- Scratch folder creation and cleanup functions (used by Phase 3).
- Delete `mock-file-system.ts`, `paths.ts`'s fake home, and the project parts
  of the mock store.

Out: checkout or worktrees (see "Later" at the end), `@` file search
(Phase 4), project trust (Phase 4), remote projects (Phase 5).

## References

- pi-env README: `LocalExecutionEnv`, `localDaemon()`, `Connection`,
  `listFiles`.
- `env/src/list-files.ts` (`LocalExecutionEnvOptions`).
- `durable/src/env/index.ts`: `ExecutionEnv`, `exec()` with argv,
  `openDirReader()`, `ListFilesOptions`.
- Durable README: Environment.
- Durable example `28-sandbox-per-conversation.ts`.

## Decisions for this phase

- **Paths are absolute and real.** The backend resolves `~`, `realpath`s the
  folder, and stores that. The API returns absolute paths plus a
  `displayPath` with the home prefix shown as `~`. The web app never guesses
  the home directory.
- **A project is a folder, not a repo.** If the folder is inside a git work
  tree, `kind = "git"` and `gitRoot` is stored. Adding a subfolder of a repo
  is allowed (monorepo packages); the project's cwd is the folder, not the
  root.
- **Duplicates:** same realpath → 409 `project_exists` with the existing
  project's id. Nested projects (one inside another) are allowed.
- **Name:** defaults to the folder's basename; editable.
- **Removing a project** deletes only the row. Its conversations keep their
  cwd and `projectId`; the UI shows "Project removed" for them (Phase 3).
  Nothing on disk is touched.
- **Missing folders:** if a project's path no longer exists, `GET` returns
  it with `missing: true`; starting a conversation in it fails with
  `project_missing`.
- **The folder browser can list any directory the backend user can read.**
  This is acceptable because only the user's own devices can reach it
  (Tailscale, plus the Phase 0 Host and Origin checks).
  It lists names only, never file contents.
- **One pi-env daemon connection** for the backend's lifetime:
  `new Connection({ command: [localDaemon()] })`, closed in `onClose`. If
  the daemon can't start (unsupported platform), fall back to
  `NodeExecutionEnv` and log a warning; `listFiles` callers then use their
  own walk (Phase 4).
- **Scratch folders** live at `<ALEX_HOME>/scratch/<uuid>`, mode 0700.

## Data (migration 3)

```sql
CREATE TABLE projects (
  id TEXT PRIMARY KEY,               -- random UUID
  name TEXT NOT NULL,
  path TEXT NOT NULL UNIQUE,         -- realpath
  kind TEXT NOT NULL CHECK (kind IN ('git', 'folder')),
  git_root TEXT,                     -- realpath of the work tree root, when kind = 'git'
  trusted INTEGER,                   -- null: not asked yet (Phase 4)
  created_at INTEGER NOT NULL,
  last_used_at INTEGER
);
```

## API (types in `packages/protocol/src/projects.ts`)

```ts
export type Project = {
  id: string;
  name: string;
  path: string;
  displayPath: string;
  kind: "git" | "folder";
  missing: boolean;
  lastUsedAt: number | null;
};
export type GitStatus = {
  branch: string | null; // null when detached
  head: string; // short sha
  dirty: boolean;
  ahead?: number;
  behind?: number;
};
export type DirectoryEntry = {
  name: string;
  path: string;
  hidden: boolean;
  isGitRoot: boolean;
};
export type DirectoryListing = {
  path: string;
  displayPath: string;
  parent: string | null;
  home: string;
  entries: DirectoryEntry[];
  truncated: boolean;
};
```

| Method | Path                         | Body / response                                                         |
| ------ | ---------------------------- | ----------------------------------------------------------------------- |
| GET    | `/api/projects`              | `Project[]`, by `lastUsedAt` desc, then name                            |
| POST   | `/api/projects`              | `{ path, name? }` → `Project`. 409 `project_exists`, 422 `not_a_folder` |
| PATCH  | `/api/projects/:id`          | `{ name }` → `Project`                                                  |
| DELETE | `/api/projects/:id`          | 204                                                                     |
| GET    | `/api/projects/:id/git`      | `GitStatus`; 404 `not_git` for folders                                  |
| GET    | `/api/projects/:id/branches` | `{ current: string \| null, local: string[], remote: string[] }`        |
| GET    | `/api/fs/directories?path=`  | `DirectoryListing`. `path` may start with `~`; default home             |

Add a `projects` socket topic sending `Project[]` on every change.

Error codes: `project_exists`, `project_not_found`, `project_missing`,
`not_a_folder`, `not_git`, `permission_denied`.

## Tasks

### 2.1 Execution environments

`env/environments.ts`:

- `openLocalDaemon()` → `Connection` (pi-env). Start lazily on first use;
  close in `onClose`.
- `createEnv(cwd)` → `new LocalExecutionEnv({ cwd, connection })`, or
  `NodeExecutionEnv` on fallback.
- Replace Phase 0's `env` option in `openAgent` with
  `({ cwd }) => createEnv(cwd ?? home)`. Durable calls it per tool call, so
  it must be cheap (no I/O in the constructor).
- A `hostEnv` (cwd `/`) for backend-side work like git commands and
  directory listing, so all file access goes through one code path.

Test: `createEnv(tmp).exec(["pwd"])` prints the real tmp path;
`listFiles` on a temp git repo skips an ignored file.

### 2.2 Folder browser API

`GET /api/fs/directories`:

- Expand `~` and `~/…`; `realpath`; reject non-absolute results with
  `bad_request`.
- Read with `openDirReader()` (or `fs.opendir` if simpler and documented as
  host-only code). Keep directories only; follow symlinks to directories.
- `hidden` = name starts with `.`. Return hidden ones too; the UI filters.
- `isGitRoot` = the entry contains `.git` (file or directory).
- Sort case-insensitively. Cap at 2,000 entries (`truncated: true`).
- `EACCES` → 403 `permission_denied`; `ENOENT`/`ENOTDIR` → 404
  `not_found`.

Tests: home default, `~` expansion, hidden flag, a permission-denied
directory, symlink to a directory listed, a file path rejected.

### 2.3 Projects store and API

`projects/store.ts` + routes:

- `add(path, name?)`: expand, `realpath`, `stat` is a directory (else
  `not_a_folder`), detect git (2.4), insert. Unique violation →
  `project_exists`.
- `list()`: add `missing` by `stat` (in parallel, 1 s timeout each, cached
  10 s).
- `touch(id)`: set `last_used_at` (Phase 3 calls it when a conversation
  starts or gets a message).
- Publish the `projects` topic after every write.

Tests: add, duplicate (also through a symlinked path), rename, delete,
missing flag.

### 2.4 Git

`projects/git.ts`, all through `hostEnv.exec([...argv], { cwd })` with a
5 s timeout, `GIT_OPTIONAL_LOCKS=0` and `GIT_TERMINAL_PROMPT=0` in the env,
so status checks never take locks or prompt:

- detect: `git rev-parse --show-toplevel` (exit 0 → git, root = stdout).
  If `git` isn't installed, every project is `folder` and the git routes
  answer `not_git`.
- status: `git status --porcelain=v2 --branch -z` → branch, head, ahead/behind,
  dirty (any entry lines).
- branches: `git for-each-ref --format=%(refname:short) refs/heads
refs/remotes`, with `origin/HEAD` removed.
- Re-detect `kind` on each `GET /git` call, and update the row if a folder
  became a repo or stopped being one.

Tests on a temp repo: clean, dirty, detached HEAD, a branch list, a
non-git folder.

### 2.5 Scratch folders

`projects/scratch.ts`:

- `createScratch()` → `{ path }` at `<home>/scratch/<uuid>`, mode 0700.
- `removeScratch(path)`: only if `path` is directly inside
  `<home>/scratch/` after `realpath` (never follow a path outside it), then
  `rm -r`.
- `sweepScratch(knownPaths)`: at boot, after the conversation index loads,
  remove scratch folders older than 1 hour that no conversation references
  (left behind by a crash between creating the folder and the
  conversation).

Tests: create/remove; refusing to remove `../` and symlinked paths; the
sweep keeps referenced folders.

### 2.6 UI: folder browser and project picker

Rebuild `components/folder-browser.tsx` on `GET /api/fs/directories`. Keep
its keyboard behavior (it's good), but the data comes from the server:

- Start at `listing.home`; show `displayPath` in the input.
- Typing filters the current listing on the client; Enter opens the
  highlighted folder; Tab completes; Backspace at a slash goes up
  (`listing.parent`); typing `.` shows hidden folders; ⌘Enter adds the
  current folder.
- A git badge on `isGitRoot` entries.
- `409 project_exists` → "Already added" with a button to select it.
  Other errors inline.
- Debounce listing requests by 100 ms; cancel stale ones (`AbortController`).

`components/project-picker.tsx` and the sidebar project filters read
`Project[]` from the `projects` topic. Show `missing` projects disabled with
"Folder not found" and a Remove action.

Delete: `features/workspace/mock-file-system.ts`, `paths.ts` (or keep only
what the browser still needs, with no fake `/Users/alex`), and `projects`,
`addProject`, `listDirectory`, `listBranches` from the mock store and
`WorkspaceData`. The mock store's conversations reference projects by id;
until Phase 3 they may show "Project removed", which is acceptable.

### 2.7 UI: git details

Before the first message of a project conversation, the composer shows the
project's current branch and a dirty dot (`GET /git`), refreshed when the
composer gains focus. No checkout yet: the branch picker from the prototype
shows the current branch read-only, with a tooltip "Switch branches in your
terminal for now".

## Later (not in this phase; track in Phase 5)

- Checkout before the first message (fails safely when dirty).
- A git worktree per conversation, so parallel conversations in one repo
  don't collide.

## Definition of done

- A user can browse their real disk, add a git repo and a plain folder, see
  the repo's branch and dirty state, rename and remove projects, and the list
  survives restarts.
- `durable`'s `env` builds `LocalExecutionEnv`s (verified by a test that
  runs a faux `bash` tool call in a project folder and sees the right
  `pwd`).
- Scratch helpers tested, including the path-safety cases.
- No mock file system code left; `grep -r "/Users/alex" apps/web/src` is
  empty.
- READMEs updated.

## Notes

Implemented tasks 2.1–2.7.

- Verified the pinned pi-env/durable 1.5.0 APIs and read the upstream source and
  sandbox example in a scratch clone outside the repository.
- Durable imports remain confined to `src/agent/`: its execution-env adapter
  exports the Node fallback and environment types to `env/environments.ts`.
  The shared connection starts only when first needed by daemon-backed
  `listFiles`; ordinary local tool operations remain Node-backed, as pi-env
  specifies. A startup failure warns once and disables daemon-backed listing.
- The folder browser uses the explicitly permitted host-only `fs.opendir`,
  `realpath`, and `stat` path. Scratch lifecycle operations are host-only too.
  Git always uses `hostEnv.exec` with argv; its `timeout` option is in seconds.
- Migration 3 stores canonical project paths and git roots. Duplicate errors
  include optional `error.projectId` for the select-existing action.
- Scratch sweep runs after the conversation index loads and obtains every
  persisted cwd through the agent boundary, including hidden conversations.
  Conversation creation/touch integration remains Phase 3 as planned.
- The remaining mock adapter contains conversations only. The browser, picker,
  sidebar project filters, and composer git details use the real API/topic.
  Rename/remove actions live in the project picker.
- Automated checks: format/lint, all workspace typechecks, backend node:test
  integration tests, web Vitest tests, and production builds pass. Tests cover
  canonical duplicates, restart persistence, missing folders/cache expiry,
  permissions, symlinks, listing cap, clean/dirty/detached git, branch parsing,
  daemon fallback, scratch traversal/symlink safety and boot recovery. A faux
  durable bash turn verifies a LocalExecutionEnv and the project cwd.
- Headless Chrome against an isolated production backend verified real disk
  browsing, hidden folders, Tab/Enter/Backspace/⌘Enter, git badges and dirty
  state, rename, reload persistence, duplicate selection, and plain-folder
  add/remove, without browser runtime errors. Physical-phone verification
  remains manual; no checkout or worktree behavior was added.

Review follow-up:

- The projects store serializes snapshots (no older list after a newer one,
  including a new subscriber's first value) and rechecks `missing` every 10 s
  while anyone subscribes, so folders deleted outside Alex appear live. A
  `stat` timeout keeps the last known answer instead of reporting missing.
- Project and folder failures are `ProjectError`s mapped to HTTP in
  `http/errors.ts`, so Phase 3's conversation service can reuse the store.
- One canonical (realpath) home is used for `~` and every `displayPath`.
- Directory listings sort before the 2,000 cap, so truncation keeps the first
  names, and stat calls run in bounded batches.
- `openAgent` requires `createEnv`; the app owns the environments' lifetime.
- The boot sweep reads cwds of live scratch conversations from the index only
  and logs instead of failing startup. Scratch removal accepts only
  `<root>/<uuid>` real directories.
- Kept for later phases: `trusted` (Phase 4), `git_root` (Phase 4 context
  file and skill discovery), `/branches` (Phase 5.10), `touch` and
  `requireAvailable` (Phase 3.2), `openLocalDaemon` (Phase 5.6/5.11).
