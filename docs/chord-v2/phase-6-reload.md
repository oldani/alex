# Phase 6: hot reload

Depends on: phase 3. Independent of phases 4 and 5.

## Goal

The owner applies backend plugin changes without restarting:

- **Settings → Developer → Apply changes**, or `npm run reload`, rebuilds the
  changed plugins and rolls them out to the server, then every running worker.
- Running conversations keep streaming, and connections stay open.
- When base code changed, the UI says a restart is needed instead.
- Nothing reloads on save.

## References

All paths are under `../pi` (see [The pi repository](README.md#the-pi-repository)).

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

## What reloads and what doesn't

| Change                                                         | Effect                                                                     |
| -------------------------------------------------------------- | -------------------------------------------------------------------------- |
| A file under `apps/backend/plugins/<name>/`                    | That plugin is dirty: Apply rebuilds it and restarts its objects           |
| A plugin's `contract.ts` imported by others                    | Every importer is dirty too (Chord tracks copied files)                    |
| `apps/backend/src/**` (base code, harness, auth, worker entry) | `base` is set: "Restart needed"; Apply doesn't apply it                    |
| `apps/web/**`                                                  | Not a plugin: Vite's HMR in dev; a page reload in production after a build |
| `package.json` of a plugin                                     | `install` is set: "Restart needed" (Alex installs nothing at runtime)      |

## Steps

### 6.1 Server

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

### 6.2 Reload-safe code (audit)

Check every plugin against the rules. Most were set in phases 2–3; this phase
verifies them:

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

### 6.3 Web

Settings → Developer, shown only when a dirty or restart mark exists, or when
`ALEX_DEV=1`:

- The changed plugins, and **Apply changes** with a spinner while it runs.
- The last result: changed per host, and failures with their message and mapped
  stack (collapsible).
- "Restart needed" with the reason (base code or dependencies changed).
- A small badge on the settings button when changes are waiting.

### 6.4 Failures

- A plugin that fails to build, or whose setup throws, keeps its old code on every
  host. The result lists it, and it stays dirty.
- A worker that crashes during its reload is reported as a host error. Its holders
  restart it with the new code (the workers component ships the current set).
- A rollout that stops at the server step doesn't reach workers.

## Tests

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

## Acceptance

- Edit a prompt section in `resources/worker.ts` while a conversation runs, click
  Apply: the run finishes, and the next turn's system prompt has the change.
- A syntax error shows in Developer, and Alex keeps working.
- All four checks pass.

## Commits

1. `feat(reload): apply plugin changes across server and workers`.
2. `feat(web): developer settings with apply changes`.
3. `test: every plugin builds as a facet`.
