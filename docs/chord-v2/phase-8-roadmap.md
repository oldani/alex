# Phase 8: roadmap on the new base

Depends on: phase 3 for every item. Item 3 (fork) also depends on phase 4
(client-chosen IDs). Each item is its own increment, in this order unless the owner
reorders. Each item gets its own spec, written by the implementing agent before it
starts and checked by the owner. This file lists the scope and the references so
that spec is quick to write.

## Shared rules

- New behavior is a plugin, or a change to the `chat` plugin. Base code changes only
  for the harness's registries.
- References are under `../pi` (see [The pi repository](README.md#the-pi-repository)):
  Durable examples in `../pi/packages/durable/test/examples/`, Chord examples in
  `../pi/packages/chord/test/examples/`, and p2 in `../pi/apps/p2/`. Durable
  examples are not in the installed package; read them in `../pi`.
- Every item adds `node:test` tests with the faux provider. Items with new screens
  add at most one Playwright test, and only for a path no other test covers.

## Items

### 1. Compaction

- **Scope:**
  - Auto compaction with pi's defaults (`reserveTokens: 16384`, `keepRecentTokens:
    20000`) through `HarnessSettings.compaction`.
  - `Chat.compact({ instructions? })` and `Chat.abortCompaction()`.
  - The `/compact [instructions]` command.
  - In the transcript: the `pi.compaction` divider, a live "Summarizing…" (from the
    status step `compacting`), and a failure banner with Retry.
- **References:** Durable example `24-compaction.ts`; Durable 1.5.1's
  per-conversation compaction settings (`configure({ compaction })`); p2
  `plugins/chat/worker.ts` (`compact`, `abortCompaction`) and
  `plugins/status/worker.ts` (`stepOf`).

### 2. Settings → General

- **Scope:**
  - Retries, `toolExecution`, steering and follow-up modes, compaction,
    `afterFailedRun`, and `maxTurns`, all live without a restart. Workers read
    `Settings` at each use (phase 3.7).
  - The theme moves to the server: Chord's `ThemeChoice` isn't used (it's a web
    surface piece), so add a `theme` key in `Settings`. The `index.html` script
    keeps a `localStorage` cache to avoid a flash.
- **References:** the settings plugin's `settingFields` (`plugins/settings/contract.ts`;
  add a key there and the values, changes, and per-key fallback follow), and pi-durable's
  `HarnessSettings`.

### 3. Fork, branches, and reset

- **Fork from a message:**
  - `Conversations.fork({ id, at: entryId, copy: newId })` makes a new catalog row
    ("Fork of …", same project and cwd; a scratch conversation gets a new scratch
    folder holding a copy of the source's) and a new worker.
  - The source worker exports the active context up to `at` as entry drafts. The new
    worker's `seed({ entries })` appends them before anything runs.
  - Files are copied with Chord's `copyFiles` when the source has any.
  - The page navigates to the copy at once (client-chosen ID). The copy shows
    "Copying…" until seeded: a persisted job on the server
    (`Conversations.operations`).
- **Reset:** `/reset [handoff]` (Durable's reset with an optional handoff message).
- **Branches panel:** forks keep `forkedFrom: { id, at }` in the catalog; the panel
  lists a conversation's forks and its parent.
- **References:**
  - p2 `plugins/sessions/server.ts` (`fork`, operations job), `plugins/sessions/
    worker.ts` (`SessionTransfer.entries`, `seed`), and `plugins/sessions/copy.ts`.
  - `docs/optimistic-ui.md` (copies).
  - Durable example `02-forks.ts` (in-worker forks, used later by `/tree`, not
    here).

### 4. Subagents

- **Scope:**
  - Foreground subagents (child conversation, nested transcript in the tool card),
    then background ones.
  - Children live in the parent's worker (Durable owned conversations). They aren't
    catalog rows, and the parent's status covers them.
- **References:** Durable examples `21-subagent-foreground.ts`,
  `22-subagent-background.ts`, `43-subagent-waits.ts`; p2 `plugins/subagents/*`.

### 5. Plan mode, approval gates, tests after edits, turn limits

- **Scope:**
  - Plan mode (read-only tools until approved).
  - An approval gate for chosen tools: a `beforeTool` hook parks on a signal; the UI
    answers through `Chat.answer({ question, value })`.
  - Tests after edits.
  - Turn limit and Continue.
- **Design:** a `Questions` object in the worker (design §20, "The Questions
  service"): typed questions, the open questions as state, and `answer`. Tools and
  gates ask it. The web shows open questions above the composer.
- **References:** Durable examples `26-plan-mode.ts`, `32-tests-after-edits.ts`,
  `33-turn-limit-and-continue.ts`, `38-signals.ts`, `39-ask-a-person.ts`,
  `44-approval-gate.ts`; p2 `docs/questions.md`.

### 6. Git checkout and worktrees

- **Scope:**
  - Switch branch before the first message (refused when dirty).
  - An optional worktree per conversation at `<home>/worktrees/<id>`.
  - Delete never removes unmerged work: refuse it, or ask.
  - Long git operations are server jobs.
- **References:** the current `projects/git.ts`.

### 7. Terminal and `!command`

- **Scope:**
  - `!cmd` (output joins the context) and `!!cmd` (display only) in the composer, as
    p2's Chat `shell`.
  - An integrated terminal with xterm.js on a plugin socket (`Http` `sockets`)
    backed by a PTY in the worker, or a terminal daemon as p2's.
- **References:** p2 `plugins/chat/shell.ts` and `plugins/terminals/*`
  (`daemon.ts`, `service.ts`); `openTerminal` in pi-env.

### 8. Remote SSH workspaces

- **Scope:**
  - Projects on another machine: a `hosts` table, a host-key accept flow, and
    `RemoteExecutionEnv` per project.
  - SSH keys under `<home>/ssh/keys/` (0600).
- **References:** p2 `plugins/envs/*` (`remote-env.ts`, `manager.ts`, `secrets.ts`),
  `docs/remote-envs.md`, and pi-env's `RemoteExecutionEnv`.

### 9. Image uploads

- **Scope:**
  - Attach images and files in the composer. They upload in chunks to the
    conversation worker's `Files` (`begin`, `append`, `finish`) through `Chat`
    methods.
  - Images go inline to models that accept them; other files are listed by path.
  - Download and preview through an `Http` route that reads `Files.read`.
- **References:** Chord example `59-chat` (chunked upload through a room) and
  `65-files.ts`; p2 `plugins/files/*` and `plugins/chat/worker.ts` (`content`,
  attachments).

## Later, optional

- **Telemetry:** a SQLite telemetry store on the server (`createSqliteTelemetry`),
  with traces from browser to server to worker, and a trace view in Developer.
- **Backup:** the store outbox and `@earendil-works/chord/sync`, as p2's
  `plugins/backup`.
- **An agent tool** that applies changes (phase 6) behind an approval gate (item 5).
- **Guests and sharing:** p2 `plugins/sharing`.
