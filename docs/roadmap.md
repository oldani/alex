# Roadmap

Alex runs on Chord v2 with one worker per conversation. The package upgrade,
server/sign-in migration, conversation workers, UX patterns, and full-text search
are implemented. [Architecture](architecture.md) is the source of truth for the
current design, layout, data ownership, security, and tests.

This roadmap contains the remaining work: hot reload first, then the product
features below. The browser end-to-end test phase is dropped; there is no planned
Playwright rollout.

## Shared rules

- Read `AGENTS.md` and [architecture](architecture.md) before implementing.
- Work on `main` in coherent, tested increments. Run `npm run format` after
  changes; before each commit run `npm run format:check`, `npm run typecheck`,
  `npm test`, and `npm run build`.
- New behavior is a plugin, or a change to the `chat` plugin. Base code changes
  only where host wiring or the harness's registries require them.
- Check Chord, Durable, and pi-ai APIs against the installed
  `node_modules/@earendil-works/*`, not memory or a newer upstream checkout.
- Methods that should feel instant await their own effects; long work is a job.
  Follow native state with `self.follow`, never copy it through a listener.
  A root opened inside a method takes `withoutAbortSignal(ctx)`; validation
  belongs in contract schemas.
- Add focused `node:test` backend tests and Vitest web tests as appropriate.
  Model tests use pi-ai's faux provider only, never real model APIs.
- Update `README.md`, `apps/web/README.md`, and `docs/architecture.md` in the
  increment that changes the behavior they describe.
- Keep the existing decisions: direct Chord plugin/worker wiring (not the app
  kit), owner-only access, external HTTPS proxying, the current Vite/React UI,
  and no backward-compatibility or old-data migration layers.

## The pi repository

The full pi monorepo is checked out next to Alex at `../pi` (from this repository's
root: `/Users/ordanissanchezsuero/Documents/repos/pi`). Every path in these docs that
starts with `../pi/` is there.

| Path                       | What it is                                                                                                        |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `../pi/packages/chord`     | Chord v2: `docs/design.md`, `docs/decisions.md`, `docs/plugin-authoring.md`, `src/**/README.md`, `test/examples/` |
| `../pi/packages/durable`   | pi-durable: `README.md`, `CHANGELOG.md`, `test/examples/`                                                         |
| `../pi/packages/ai`        | pi-ai: providers, `Models`, `CredentialStore`, the faux provider                                                  |
| `../pi/packages/codemode`  | pi-codemode: the sandbox                                                                                          |
| `../pi/packages/env`       | pi-env: execution environments, the local daemon, `RemoteExecutionEnv`                                            |
| `../pi/packages/schema`    | pi-schema: schema builders and validation                                                                         |
| `../pi/packages/telemetry` | pi-telemetry (later, optional)                                                                                    |
| `../pi/apps/p2`            | p2: the reference app. `README.md`, `docs/p2-notes.md`, `docs/optimistic-ui.md`, `src/`, `plugins/`, `test/p2/`   |

- **What Alex compiles against** is `node_modules/@earendil-works/*`, pinned at
  1.5.2. The checkout in `../pi` may be ahead of 1.5.2. When the two differ, the
  installed package wins:
  - Check signatures in its `dist/**/*.d.ts` (and `src/` for Chord, which ships it).
  - Use `../pi` for docs, examples, tests, implementation details, and p2.
  - To read `../pi` exactly as released, use the 1.5.2 release commit:
    `git -C ../pi show b4afdddf4:<path>` ("Release v1.5.2"; the local checkout has
    no `v1.5.2` tag).
- **Run a Chord example** from `../pi/packages/chord`: `node --conditions=source
  --experimental-strip-types test/examples/<name>.ts`.
- **p2 is a moving prototype** (its README says it will be replaced). Copy patterns
  and adapt small files with an attribution header comment ("Adapted from
  pi/apps/p2/<path> (MIT)"). Never import from `../pi`.
- `../pi` is read-only for this work: don't edit or commit there.

## Hot reload

### Goal

The owner applies backend plugin changes without restarting:

- **Settings → Developer → Apply changes**, or `npm run reload`, rebuilds the
  changed plugins and rolls them out to the server, then every running worker.
- Running conversations keep streaming, and connections stay open.
- When base code changed, the UI says a restart is needed instead.
- Nothing reloads on save.

### References

All paths are under `../pi` (see [The pi repository](#the-pi-repository)).

- Chord (`../pi/packages/chord/`):
  - `src/node/plugins/README.md`: `state`, `build`, `rollout`, `step`, marks, the
    watcher.
  - `src/node/workers/README.md`: `workers.step(name)`.
  - `docs/design.md` §21 (reload and rollout, "What a user sees during a reload").
  - Changelog 1.5.1: reload restarts every affected object; old work finishes on
    old code within `reloadDrainTimeout` (5 s).
  - Examples `33-reload.ts`, `35-plugins`, `36-plugin-failures`, `43-rollout`,
    `64-old-work.ts`.
- p2 (`../pi/apps/p2/`): `src/hosts/server.ts` (`reload`), `src/hosts/dev.ts`, and `scripts/reload.mjs`.
  The "Plugin reloads" section of `docs/p2-notes.md`.

### What reloads and what doesn't

| Change                                                         | Effect                                                                     |
| -------------------------------------------------------------- | -------------------------------------------------------------------------- |
| A file under `apps/backend/plugins/<name>/`                    | That plugin is dirty: Apply rebuilds it and restarts its objects           |
| A plugin's `contract.ts` imported by others                    | Every importer is dirty too (Chord tracks copied files)                    |
| `apps/backend/src/**` (base code, harness, auth, worker entry) | `base` is set: "Restart needed"; Apply doesn't apply it                    |
| `apps/web/**`                                                  | Not a plugin: Vite's HMR in dev; a page reload in production after a build |
| `package.json` of a plugin                                     | `install` is set: "Restart needed" (Alex installs nothing at runtime)      |

### Steps

#### Server

- `apps/backend/src/hosts/reload.ts`: `applyChanges(ctx)`:
  1. `const built = await plugins.build(plugins.state.value.dirty, ctx)`.
  2. `return plugins.rollout([plugins.step("server", host), workers.step("workers")],
     built, ctx)`.

  Apply one at a time: a second call while one runs waits for it, then builds what is
  still dirty.
- **`Developer` contract** (plugin `developer`, server, remote, owner):
  - **State:**
    - `state`: `{ dirty: string[], restartNeeded: boolean, applying: boolean,
      last?: { at, result } }`. `restartNeeded` is `base || install.length > 0`,
      from `plugins.state`, followed with `followNative`.
    - `last.result`: the rollout steps, listing each host's changed plugins and each
      failed plugin with its mapped stack (`mapStack`). Messages only; never send
      file contents.
  - **Methods:** `apply()` runs `applyChanges`. It's a persisted job only if it must
    survive a restart; it needn't, so a plain method awaiting the rollout is enough.
  - The plugin is itself reloadable. That's fine: its old object finishes the call
    on old code.
- **Loopback `POST /_alex/reload`** for `npm run reload`: the owner key's HMAC
  challenge, like `owner-link`. It answers the rollout as JSON.
  `apps/backend/scripts/reload.ts` prints a summary.
- **Dev:** `npm run dev` runs the backend with `node --watch` on base code only
  (`--watch-path=src`), so plugin edits don't restart the server. Plugin edits wait
  for Apply. Document this in `README.md`.

#### Reload-safe code (audit)

Audit every plugin against the reload-safety rules already established by the
architecture:

- **No module-level state** in plugin files: caches and natives live in objects
  (`self.open`).
- **A root opened inside a method** takes `withoutAbortSignal(ctx)`.
- **Long work is a job:** the title job is a Durable task already. Anything else
  over 5 s (login flows, git operations) must finish or be a job. Provider login
  flows live up to 10 minutes in the providers plugin's native; a reload of that
  plugin cancels an open sign-in after the 5 s drain. Decide whether that is
  acceptable (the owner starts it again) or move flows into base code.
- **No callbacks between objects:** registries only, looked up at each use. The
  harness reads `Extensions`, `HarnessConfig`, and `InputGates` per call.
- **No `import.meta`, `__dirname`, or top-level `await`** in plugins: the build
  refuses them. Use `pluginFile`.

#### Web

Settings → Developer, shown only when a dirty or restart mark exists, or when
`ALEX_DEV=1`:

- The changed plugins, and **Apply changes** with a spinner while it runs.
- The last result: changed per host, and failures with their message and mapped
  stack (collapsible).
- "Restart needed" with the reason (base code or dependencies changed).
- A small badge on the settings button when changes are waiting.

#### Failures

- A plugin that fails to build, or whose setup throws, keeps its old code on every
  host. The result lists it, and it stays dirty.
- A worker that crashes during its reload is reported as a host error. Its holders
  restart it with the new code (the workers component ships the current set).
- A rollout that stops at the server step doesn't reach workers.

### Tests

- **Rollout during a run:**
  1. Start a conversation running a slow faux stream.
  2. Edit the `titles` plugin.
  3. Apply.
  4. Expect: the stream finishes; the next title comes from the new code; the
     server and the worker both report `titles` changed.
- **A broken edit** (syntax error): Apply reports the failure; the old code keeps
  working; the plugin stays dirty; fixing it and applying again succeeds.
- **Base code edit:** `restartNeeded` turns true and Apply doesn't reload it.
- **`POST /_alex/reload`** without the key proof is 401.
- **The audit:** a test builds every plugin with `buildFacet` (p2's
  `plugin-layout.test.ts`), so `import.meta` and forbidden imports fail CI, not
  Apply.

### Acceptance

- Edit a prompt section in `resources/worker.ts` while a conversation runs, click
  Apply: the run finishes, and the next turn's system prompt has the change.
- A syntax error shows in Developer, and Alex keeps working.
- All four checks pass.

### Commits

1. `feat(reload): apply plugin changes across server and workers`.
2. `feat(web): developer settings with apply changes`.
3. `test: every plugin builds as a facet`.

## Product features

Each item is its own increment, in this order unless the owner reorders. Each
gets a spec written by the implementing agent and checked by the owner before
implementation. The worker and client-chosen ID prerequisites are already in
place. Fork creates a new conversation and worker with copied history, not an
in-worker branch.

References below use the sibling pi repository: Durable examples are in
`../pi/packages/durable/test/examples/`, Chord examples in
`../pi/packages/chord/test/examples/`, and p2 in `../pi/apps/p2/`. Durable examples
are not shipped in the installed package.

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
    `Settings` at each use.
  - The theme moves to the server: Chord's `ThemeChoice` isn't used (it's a web
    surface piece), so add a `theme` key in `Settings`. The `index.html` script
    keeps a `localStorage` cache to avoid a flash.
- **References:** the settings plugin's `settingFields` (`apps/backend/plugins/settings/contract.ts`;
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
  - `../pi/apps/p2/docs/optimistic-ui.md` (copies).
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
- **Design:** a `Questions` object in the worker (Chord's `docs/design.md` §20, "The Questions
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
- **References:** the current `apps/backend/src/projects/git.ts`.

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
- **An agent tool** that applies [plugin changes](#hot-reload) behind an approval gate (item 5).
- **Guests and sharing:** p2 `plugins/sharing`.
