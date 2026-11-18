# Plan: Alex updates itself

Status: approved in direction, waiting for the owner's go-ahead to build. It
replaces the [hot reload](../roadmap.md#hot-reload) item in the roadmap.

This plan is written for the agent that implements it. Read
[AGENTS.md](../../AGENTS.md) and [architecture.md](../architecture.md) first.
Every path below is relative to the repository root.

## Goal

The owner runs one Alex and uses it both for other projects and to build Alex
itself. When a conversation finishes a change to Alex, the change goes live
without the owner restarting anything, running a dev server, or pressing a
button.

Today:

- `npm start` runs `tsx src/server.ts` once. Any backend change needs a manual
  restart.
- The UI updates only under `npm run dev`, through Vite's dev server.
- Chord's watcher marks changed plugins in `plugins.state`, but nothing
  applies them. `test/workers/reload.test.ts` shows that a manual
  `plugins.build` and `plugins.rollout` already work.

## What the owner sees

1. The owner asks a conversation to change Alex.
2. The agent edits the code, runs the tests it needs, then calls the
   `apply_changes` tool.
3. The tool runs `npm run typecheck`, then applies the change in the cheapest
   way that works:

   | What changed                                         | What applying does                                     |
   | ---------------------------------------------------- | ------------------------------------------------------ |
   | Files the web build read                             | Builds the web app. Open pages reload onto it.         |
   | A plugin in `apps/backend/plugins/`                  | Reloads that plugin on the server and running workers. |
   | Base code, such as `apps/backend/src/` or a lockfile | Restarts the server. Pages reconnect by themselves.    |

4. The tool reports what it applied, or why it applied nothing. A failed check
   applies nothing, and the old code keeps running.

Saving a file applies nothing. Only `apply_changes` does, because a watcher
can't tell when an edit that spans several files is finished.

## Decisions

These are settled. Don't reopen them while you implement.

- **No rollback.** If a restarted server fails to start, the supervisor prints
  the error and exits. The owner fixes the code and runs `npm start` again.
- **Applies everything.** Apply ships every change in the checkout, including
  another conversation's unfinished edit. Alex doesn't track which
  conversation changed what, and doesn't block.
- **Provider sign-ins are cancelled.** Reloading the providers plugin, or a
  restart, cancels a sign-in in progress. The owner starts it again.
- **No button and no CLI.** The agent applies changes. The owner never has to.
- **No stored data changes.** Nothing here writes to `ALEX_HOME`, `localStorage`,
  or any table. The build record lives in `apps/web/dist/`, which is build
  output. `docs/storage.md` doesn't change.

## Libraries

Build on what Alex already has. Don't add dependencies.

| Need                         | Use                                                                       |
| ---------------------------- | ------------------------------------------------------------------------- |
| Which plugins changed        | Chord: `plugins.state.value.dirty`, `.install`, `.set`                    |
| Whether base code changed    | Chord: `plugins.state.value.base`, `plugins.watchBase`, `workers.build()` |
| Build and roll out plugins   | Chord: `plugins.build`, `plugins.rollout`, `plugins.step`, `workers.step` |
| Resume runs after a restart  | Durable: runs resume when a worker opens; `replay: "safe"` tools rerun    |
| Build the web app            | Vite: the existing build, with `emptyOutDir: false` and a small plugin    |
| Supervise the server         | Node: `child_process.fork` and its IPC channel                            |
| Tell pages about a new build | Chord: a remote contract's state on the existing connection               |

Signatures are in `node_modules/@earendil-works/chord/dist/node/plugins/plugins.d.ts`
and `dist/node/workers/workers.d.ts`. Chord's example `43-rollout` shows the
server and worker rollout: run
`git -C ../pi show b4afdddf4:packages/chord/test/examples/43-rollout/main.ts`.

Rejected, so you don't try them:

- **pm2 or nodemon.** pm2 is a background daemon with its own logs and can't
  pass the list of working conversations to the new server. nodemon and
  `tsx watch` restart on every save.
- **Chord's web surface.** It would mean moving the Vite and Tailwind app into
  plugin scripts.
- **vite-plugin-pwa's update prompt.** It needs polling and duplicates what
  Chord already pushes.

## Overview of the parts

```text
npm start
  └─ supervisor (apps/backend/scripts/supervisor.ts, imports nothing from Alex)
       └─ server (apps/backend/src/server.ts)
            ├─ Updates coordinator (apps/backend/src/hosts/updates.ts, base code)
            │    ├─ typecheck and web build (child processes in the checkout)
            │    ├─ plugin build and rollout (Chord)
            │    └─ restart request (IPC to the supervisor)
            ├─ developer plugin, server facet: the Developer contract
            └─ workers
                 └─ developer plugin, worker facet: apply_changes and its prompt section
browser
  └─ holds Developer (owner variant), reloads when its build ID changes
```

The coordinator is base code, so that reloading the developer plugin can't
replace the code that runs the rollout.

## Commit 1: the supervisor and restarts

`feat(supervisor): npm start runs Alex under a supervisor that restarts it`

### The supervisor script

Create `apps/backend/scripts/supervisor.ts`.

- Run it with plain `node`. Node 22.19 strips types, so use only erasable
  TypeScript: no enums, no namespaces, no parameter properties.
- Import only `node:` modules. It must never need a reload itself.
- Usage: `node scripts/supervisor.ts <entry>`, where `<entry>` is the server
  file. Tests pass a fixture entry.
- Fork the entry with `fork(entry, [], { stdio: "inherit", execArgv: [...] })`.
  The `execArgv` is `["--env-file-if-exists=.env", "--import", "tsx"]`. Pass
  the environment through, plus:
  - `ALEX_SUPERVISED=1`.
  - `ALEX_RESUME`: a JSON array of conversation IDs. It's `[]` on the first
    start.
  - `ALEX_RESTARTED=1` on every start after the first.
- Messages from the child, on its IPC channel. Validate each one and ignore
  anything else:
  - `{ type: "ready" }`: the server listens.
  - `{ type: "restart", resume: string[] }`: restart the server.
- On `restart`:
  1. Send the child `SIGTERM`.
  2. Wait for it to exit. After 10 seconds, send `SIGKILL`.
  3. Fork a new child with `ALEX_RESUME` set to the message's `resume`.
  4. Print one line, such as `Alex: restarted`.
- When a child exits without a restart request:
  - Before `ready`: print `Alex failed to start. Fix the error above, then run
    npm start again.` and exit with code 1.
  - After `ready`: exit with the child's exit code. A crash isn't restarted
    automatically. This matches today's behavior.
- On `SIGINT` or `SIGTERM`, stop accepting restarts, send the child `SIGTERM`
  unless it already got the signal from the terminal, wait for it to exit,
  then exit. Ctrl-C reaches both processes because they share a process group.
- Workers are detached process groups, but Chord's worker main shuts down when
  its parent's IPC channel disconnects (`main.js`, `port.on("disconnect")`). A
  `SIGKILL`ed server therefore still ends its workers. Don't kill worker groups
  yourself.

### Scripts

In `apps/backend/package.json`:

- `"start": "node scripts/supervisor.ts src/server.ts"`.
- `"dev": "node scripts/supervisor.ts src/server.ts"`. Remove `node --watch`.

The root `package.json` already runs these through `npm run start -w` and
`concurrently`. Leave `start:backend` as it is.

### The server side

In `apps/backend/src/server.ts`:

- In `main()`, after `createServer` resolves and the server listens, send
  `{ type: "ready" }` when `process.send` exists.
- Print the owner link only when `ALEX_RESTARTED` is not set. A restart must
  not issue a new token every time.
- Parse `ALEX_RESUME` in `main()` with a schema at the boundary, and pass the
  IDs to `createServer` as a new option, `resume: string[]`.
- Add a function that requests a restart. Put it in a new base file,
  `apps/backend/src/hosts/restart.ts`:

  ```ts
  /** Asks the supervisor to restart the server; `undefined` when no supervisor runs it. */
  export function supervisor():
    | { restart(resume: readonly string[]): void }
    | undefined;
  ```

  It returns a value only when `process.env.ALEX_SUPERVISED === "1"` and
  `process.send` exists. `createServer` takes it as an option, so tests can
  pass a fake: `supervisor?: { restart(resume: readonly string[]): void }`.

### Waking conversations after a restart

Durable keeps every run. A run that a restart stopped picks up where it left
off when its worker opens again. Alex opens a worker only when something holds
its conversation, so the new server must open the workers that ran before.

- Add a remote contract in base code, served by every worker. Put it in
  `apps/backend/src/app/v1/index.ts`, next to the host kinds:

  ```ts
  /** Held by the server to start a conversation's worker; it has no members. */
  export const ConversationWorker = remote("alex.conversation-worker", {
    version: 1,
    params: {},
    hostAddress: conversationHost,
    variants: { server: {} },
  });
  ```

  Check how `remote` is declared in `src/app/v1/index.ts` and match how params
  map to the host address. p2's `WorkerBoundary` in
  `../pi/apps/p2/src/runtime/session-worker.ts` is the model.
- Serve it in `workerCore` (`apps/backend/src/harness/core.ts`) for the
  `server` principal only. It has no members.
- In `createServer`, after `plugins.load`, for each ID in `options.resume`:
  get the object, then release it. Log and ignore failures, for example a
  deleted conversation. The worker stays alive while Durable has work, as
  `Liveness` already ensures. `worker.ts` already calls `durable.resume()`.
- The list of conversations to wake is every worker in
  `workers.workers.state.value` with status `starting` or `running`. Idle
  workers among them stop again after `idleMs`, which costs little.

### Tests

Put them in `apps/backend/test/updates/`.

- `supervisor.test.ts` runs the real supervisor with a fixture entry in
  `test/support/` that sends `ready`, then `restart` with
  `["a", "b"]`, and writes `ALEX_RESUME` and `ALEX_RESTARTED` to a file
  named by an environment variable. Assert that the second child got the list
  and `ALEX_RESTARTED=1`. Also assert that a fixture exiting before `ready`
  makes the supervisor exit with code 1.
- `resume.test.ts` uses `workerFixture` with a slow faux answer
  (`tokensPerSecond: 1`). Start a run, close the server, then create a new
  server on the same home with `resume: [id]` and no client holding the
  conversation. Assert that the run finishes, by reading the transcript after
  it does. `test/workers/recovery.test.ts` shows how to read a resumed run.

### Docs

- `docs/operations.md`, **Run the built app**: `npm start` runs Alex under a
  supervisor. Say what happens when a restarted server fails to start.
- `docs/architecture.md`: replace the paragraph that starts "Chord's watcher
  marks changed plugins" with a short section, **Alex updates itself**, which
  later commits extend. This commit covers the supervisor and waking
  conversations.

## Commit 2: web builds and page reloads

`feat(web): publish web builds and reload open pages`

### The build record

Create `apps/web/build-record.ts`, a Vite plugin that `vite.config.ts` adds.

- At config time, make a build ID with `crypto.randomUUID()`. Expose it to the
  page with `define: { __ALEX_BUILD__: JSON.stringify(id) }` for `vite build`
  only. In `vite` (dev), define it as `null`. Declare it in a `.d.ts` file in
  `apps/web/src/`.
- In `generateBundle`, collect the inputs: every module ID of every output
  chunk (`chunk.moduleIds`), without IDs that start with `\0`, without
  anything under `node_modules`, and without query strings. Add these files
  explicitly: `apps/web/index.html`, `apps/web/vite.config.ts`,
  `apps/web/build-record.ts`, `apps/web/package.json`, and the root
  `package-lock.json`. The module graph includes the backend contracts that
  the `@plugins` alias imports, so a contract change counts as a web change.
  Check that Vite 8 (Rolldown) fills `moduleIds`. If it doesn't, collect IDs
  in a `transform` hook instead.
- In `closeBundle`, write `apps/web/dist/.alex-build.json`:

  ```ts
  type BuildRecord = {
    id: string;
    /** Absolute path to the SHA-256 of its bytes, hex. */
    inputs: Record<string, string>;
    /** Files under dist/assets that this build wrote. */
    files: string[];
    /** The previous build's `files`. */
    previous: string[];
  };
  ```

  Read the previous record first, if there is one, to fill `previous`.
- Then prune: delete each file in `dist/assets/` that is in neither `files`
  nor `previous`. An open page that runs the previous build can still load its
  lazy chunks.
- In `vite.config.ts`, set `build: { emptyOutDir: false }`.

`dist/index.html` is read at each page request already (`src/web/routes.ts`),
so a finished build is served at once. The service worker never caches HTML
(`navigateFallback: null`), and assets have content hashes, so it needs no
change.

### Publishing the build ID

Create the developer plugin, `apps/backend/plugins/developer/`, with
`package.json` (`"name": "@alex/developer"`), `contract.ts`, and `server.ts`.

```ts
export const Developer = remote("alex.developer", {
  version: 1,
  params: {},
  hostAddress: serverHost,
  variants: {
    owner: { state: { webBuild: nullable(str()) } },
  },
});
```

For now the server facet reads `<webDist>/.alex-build.json` at activation,
using `ServerInfo` for paths if needed, and serves its `id`, or `null` when the
file is missing. Commit 3 moves this into the coordinator.

### Reloading the page

Create `apps/web/src/lib/page-update.ts` and use it once in `App.tsx`.

- Hold `Developer` with `useContract`. When `webBuild` is a string that
  differs from `__ALEX_BUILD__`, and `__ALEX_BUILD__` is not `null`, a new
  build is waiting.
- Reload with `location.reload()` once the page can lose nothing:
  - Every outbox has only accepted messages (`sent` set). Add an exported
    function to `features/composer/outbox.ts` that checks every outbox
    `outboxOf` made.
  - `conversationStarts` (`features/composer/conversation-start.ts`) has no
    start in progress. Add a method that says so.
  - Every composer text is empty, or saved as the conversation's server draft.
    The new-conversation text (`NEW_DRAFT`) is never saved, so it must be
    empty. Use `dirty()` from `features/composer/draft-sync.ts` with the syncs
    that `use-server-draft.ts` keeps. Export a function from there that
    checks every key `composer-text.ts` knows.
- While a new build waits and the page can't reload, check again when any of
  those change, when the page becomes hidden, and every 5 seconds.
- Don't reload under Vite's dev server: `__ALEX_BUILD__` is `null` there.

### Tests

- Vitest beside `page-update.ts`: a waiting build reloads at once when nothing
  is unsaved, waits while the outbox holds a message, and reloads after the
  message is accepted. Mock `location.reload`.
- Vitest for the build record pruning, as a pure function: given the files in
  `dist/assets`, the new record, and the previous one, it returns the files to
  delete. Keep the file system out of the function.
- Backend: in `test/server/server.test.ts` style, write a fixture
  `.alex-build.json` into a temporary `dist` and assert that an owner client
  reads its `id` from `Developer`.

### Docs

`docs/architecture.md`, **Alex updates itself**: how a page notices and loads
a new build, and what it waits for.

## Commit 3: the coordinator

`feat(updates): apply web, plugin, and base changes from one coordinator`

### Where it lives

Create `apps/backend/src/hosts/updates.ts`. Register it like
`ConversationWorkers`:

- In `apps/backend/src/app/v1/server.ts`:

  ```ts
  export const Updates = keyedRegistry<
    import("#src/hosts/updates.ts").Updates
  >("alex.updates");
  ```

- In `createServer`'s core facet: `serveKeyed(facets, Updates)` and
  `self.contribute(Updates, { default: updates })`.

### Its interface

```ts
export type PluginOutcome = {
  plugin: string;
  outcome: "applied" | "removed" | "failed";
  /** Build errors as `file:line:column: message`, or a host's error. */
  errors?: string[];
};
export type ApplyResult =
  /** Nothing changed since this server started or last applied. */
  | { kind: "current"; startedAt: number }
  /** A check failed; nothing was applied. `output` is the tail of the command's output. */
  | { kind: "refused"; check: "typecheck" | "web"; output: string }
  | {
      kind: "applied";
      web: boolean;
      plugins: PluginOutcome[];
      /** The server restarts once the answer is sent. */
      restarting: boolean;
    };
export type Updates = {
  /** The checkout this server runs from: the repository root. */
  readonly checkout: string;
  /** The web build pages should run, or `null` when none is built. */
  webBuild(): string | null;
  subscribe(listener: () => void): () => void;
  /** Applies every change. Calls run one at a time: a second call waits for the first, then applies what is left. */
  apply(context: Context): Promise<ApplyResult>;
};
```

`createUpdates` takes its dependencies, so tests can replace the slow parts:

```ts
export function createUpdates(options: {
  plugins: Plugins;
  host: Host<AlexPrincipal>;
  workers: ConversationWorkers;
  webDist: string;
  supervisor: { restart(resume: readonly string[]): void } | undefined;
  /** Runs `npm run typecheck`, then `vite build`; tests pass fakes. */
  commands?: {
    typecheck(context: Context): Promise<CommandResult>;
    buildWeb(context: Context): Promise<CommandResult>;
  };
}): Updates;
type CommandResult = { ok: boolean; output: string };
```

- `checkout` comes from this file's location, with `import.meta.url`. Base
  code may use it. Plugins may not.
- The default commands run `npm run typecheck` in `checkout`, and
  `npm exec -w @alex/web -- vite build`. Use `execFile` with a 10-minute
  timeout and the context's abort signal. Keep the last 8 KiB of combined
  output.

### Deciding what changed

- **Plugins:** the names in `plugins.state.value.dirty` and `.install`, and
  whether `.set` is true. `plugins.build` discovers added and removed plugins
  when the set changed.
- **Base code:** `plugins.state.value.base`. Two changes make this complete:
  - In `src/hosts/plugins.ts`, add these files to `base`: the root
    `package.json` and `package-lock.json`, and `apps/backend/package.json`.
    `apps/backend/src/` is already there.
  - In `createServer`, replace `void workers.workers.build()` with a call that
    passes a successful build's `inputs` to `plugins.watchBase`, so worker
    base changes count too.
- **Web:** read `<webDist>/.alex-build.json` and hash each input. The web
  changed when a hash differs, an input is gone, or the record is missing.
  Apply web changes only when `webDist` is the checkout's `apps/web/dist`. If
  `ALEX_WEB_DIST` points elsewhere, skip web changes and say so in the result.

### The apply steps

Run these in order. Stop at the first failure.

1. If nothing changed, return `current`.
2. Run the typecheck. If it fails, return `refused` with `check: "typecheck"`.
3. If the web changed, build it. If the build fails, return `refused` with
   `check: "web"`. Don't publish the new ID yet.
4. If base code changed:
   1. Collect the IDs of workers that are `starting` or `running`.
   2. If there is no supervisor, throw `domainError("restart_unavailable",
      "Restart Alex with npm start to apply base changes")`. Add
      `restart_unavailable` to `ErrorCode`.
   3. Return `applied` with `restarting: true`. After the answer is sent, on
      `setImmediate`, call `supervisor.restart(ids)`.

   The new server loads every plugin and the new web build from disk, so a
   restart covers all three kinds of change.
5. Otherwise, if plugins changed:
   1. `const built = await plugins.build(names, context)`.
   2. If any facet failed to build, roll out nothing. Return each failed
      plugin with its errors and the others as not applied. p2's `rebuild` in
      `../pi/apps/p2/src/hosts/server.ts` shows how to read failed facets.
   3. Otherwise run `plugins.rollout([plugins.step("server", host),
      workers.workers.step("workers")], built, context)`.
   4. Turn the `RolloutResult` into outcomes. A plugin failed if any host
      reports it in `report.failed`, if a host has an `error`, or if the
      rollout stopped before a step that ships it. A plugin in
      `built.removed` was removed. Every other built plugin was applied. Chord
      keeps failed plugins dirty by itself. p2's `rolledOutcomes` in the same
      file is the model.
6. If the web was built, read the new record and publish its ID: set the
   value `webBuild()` returns and call the listeners.
7. Return `applied`.

### The Developer contract follows the coordinator

In `plugins/developer/server.ts`, serve `webBuild` from the coordinator,
following it with `self.follow` (AGENTS.md: native state goes through
`self.follow`). Read the registry at each use. Delete the file reading that
commit 2 added there.

### Provider sign-ins

Make sure a reload of the providers plugin cancels a sign-in cleanly. The
login native's close must abort the pi-ai flow, and the `Login` object must end
with a message such as "Sign-in was cancelled because Alex updated. Start it
again." Check `plugins/providers/logins.ts` and how the page shows an ended
`Login` in `apps/web/src/components/provider-sign-in.tsx`.

### Tests

In `apps/backend/test/updates/updates.test.ts`, use `workerFixture` (it copies
the plugins to a temporary root) and fake commands:

- Nothing changed: `current`.
- A failing fake typecheck: `refused`, and a plugin edit stays unapplied and
  dirty.
- A plugin edit, as in `test/workers/reload.test.ts`: `applied`, the edit is
  live on the server and in a running worker, and the plugin is no longer
  dirty.
- A plugin with a syntax error: that plugin `failed` with an error that names
  the file, and nothing else changes.
- A base change with a fake supervisor: `applied` with `restarting: true`,
  and the fake got the ID of the running conversation. Make the base change by
  pointing `base` at a temporary file in the fixture, so the test never writes
  to the real `src/`. Add an option to `openPlugins` for that if needed.
- A base change without a supervisor: `restart_unavailable`.

Also add `test/updates/facets.test.ts`: every plugin in `apps/backend/plugins/`
builds as a facet with `plugins.build`. This was planned commit 3 of the old
hot reload item.

### Docs

`docs/architecture.md`, **Alex updates itself**: the apply steps, how changes
are detected, and the result kinds.

## Commit 4: the tool and its prompt section

`feat(developer): the apply_changes tool and its prompt section`

### The worker variant

Extend `Developer` with a worker variant:

```ts
worker: {
  state: { checkout: str() },
  methods: { apply: method(obj({}), applyResultSchema) },
},
```

- Define `applyResultSchema` in the contract with pi-schema, matching
  `ApplyResult`.
- The server facet answers the worker variant only for `worker` principals.
  Check `ctx.principal?.kind === "worker"` in the method, as the status plugin
  does.
- `apply` calls `Updates.apply(ctx)`. Typecheck and the web build can take
  minutes. Check whether Chord bounds a method call's duration, and pass the
  tool's context through so a stop cancels the commands.

### The tool

Create `plugins/developer/worker.ts` and `plugins/developer/tool.ts`, modeled
on p2's `../pi/apps/p2/plugins/dev-tools/tool.ts` and on
`plugins/artifacts/worker.ts` for how Alex contributes an extension.

- Contribute it under `Extensions` as `alex.developer`.
- Name: `apply_changes`. Parameters: `obj({})`.
- Description:

  > Applies your finished changes to the Alex that runs this conversation. It
  > runs the typecheck, then rebuilds the web app, reloads changed plugins, or
  > restarts the server, whichever the changes need. Call it once your edits
  > are done and tested. A failed check applies nothing.

- `replay: "safe"`. When a restart cuts the call off, Durable runs it again on
  the new server. That run finds nothing changed and returns `current`.
- Output text, one per result kind:
  - `current`: `Alex is up to date. The server started <n> seconds ago.`
  - `refused`: `Nothing applied: the <typecheck|web build> failed.` and the
    output.
  - `applied`: one line per part: `Web app rebuilt; open pages reload.`, one
    line per plugin (`@alex/titles: applied`, with errors indented under a
    failed one), and `Restarting Alex. This conversation continues on its own
    afterwards.` Set `isError` when any plugin failed.

### The prompt section

Add a section, `alex_development`, to the same extension:

> You're working on the Alex checkout that runs this conversation. Saving a
> file changes nothing that runs. When a change to Alex is done and tested,
> call apply_changes. It applies web, plugin, and server changes, whichever
> are needed.

Show it only when `input.env?.cwd` is the checkout or inside it. Get the
checkout from the `Developer` worker variant's `checkout` state. Don't compute
it in the worker: the worker base runs from a bundle under
`<ALEX_HOME>/cache/`, so `import.meta.url` there doesn't point at the
checkout, and plugins may not use it anyway.

### Tests

In `apps/backend/test/updates/tool.test.ts`, with `workerFixture` and faux
tool calls (`fauxToolCall`), as other tool tests do:

- The model calls `apply_changes` after a plugin edit, and the tool result
  says the plugin was applied.
- A conversation whose cwd is the checkout gets the prompt section. A scratch
  conversation doesn't. Read the system prompt from the transcript's
  `pi.system` entries.
- A base change with a fake supervisor: the result says Alex restarts. Then
  run a second server on the same home with `resume`, and assert that the
  conversation's run finishes.

### Docs

- `docs/architecture.md`, **Alex updates itself**: the tool, its prompt
  section, and how a restart resumes the calling conversation.
- `docs/roadmap.md`: remove the **Hot reload** item.
- Delete this plan.

## Known limits

Write these into `docs/architecture.md` with the last commit.

- A change to `scripts/supervisor.ts` itself applies only when the owner runs
  `npm start` again.
- A dependency change needs `npm install` before apply. The agent runs it, as
  it would anyway.
- A restart stops every running conversation for a few seconds. Each resumes
  from where Durable left it. Tools that aren't replay-safe report
  `interrupted`, as after a crash.

## References

p2 does most of this:

- `../pi/apps/p2/plugins/dev-tools/tool.ts`: the tool and its prompt section.
- `../pi/apps/p2/scripts/dev.mjs`: a supervisor that restarts on request and
  passes the running workers to the new server.
- `../pi/apps/p2/src/hosts/server.ts`: `rebuild`, `rolledOutcomes`, and how
  the new server wakes the workers in its resume list.
- `../pi/apps/p2/docs/p2-notes.md`, the "Dev mode" section.

When you copy a small file from p2, add a header such as
`Adapted from pi/apps/p2/<path> (MIT)`.

Chord: `src/node/plugins/README.md`, section 21 of `docs/design.md`, and the
examples `33-reload.ts`, `36-plugin-failures`, and `43-rollout` under
`../pi/packages/chord/`. Read them as released with
`git -C ../pi show b4afdddf4:<path>`.
