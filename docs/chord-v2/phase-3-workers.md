# Phase 3: conversations in workers

Depends on: phase 2. Unblocks: phases 4, 5, 6, 8.

## Goal

Each conversation runs in its own worker process, with its own Chord store holding
Durable's records (`StoreStorage`) beside the worker's own tables and files. The
browser reaches a conversation through contracts over the one `/chord` link; the
server relays to the worker. The server keeps a catalog so the sidebar never starts
a worker. The old conversation code that phase 2 left unreferenced (`agent/`,
`durable.sqlite`, the in-memory index) and `packages/protocol` are moved or deleted.

## References

All paths are under `../pi` (see [The pi repository](README.md#the-pi-repository)).

- Chord (`../pi/packages/chord/`):
  - `src/node/workers/README.md`: `createWorkers`, `workerMain`, the worker base,
    failures, `busy`.
  - `docs/design.md` §24 (Durable integration: the harness object, `resume()` after
    load, registries looked up at each use) and §10 ("Data belonging to a host").
  - Examples in `test/examples/`: `41-workers`, `42-worker-crash`, `43-rollout`,
    `66-host-data.ts`.
- Durable (`../pi/packages/durable/`): `test/examples/35-durable-on-the-store.ts`,
  `src/storage/store/` (`StoreStorage`).
- p2 (`../pi/apps/p2/`):
  - `src/hosts/worker.ts` (entry), `src/runtime/worker.ts` (core worker facet,
    `Liveness`, `HarnessHost`, `openHarness`), `src/runtime/durable.ts`
    (`Extensions` → Durable `RegistryReader`).
  - `src/hosts/session-workers.ts` (generations, crash policy, logs).
  - `src/runtime/session-store.ts`.
  - `plugins/chat/worker.ts` (Conversation and Chat objects, the view as a derive over
    `observeConversation`, entries paging, send and steer).
  - `plugins/status/*` (the worker pushes its status), `plugins/sessions/*` (the
    catalog, create with a client-chosen ID, archive and delete).
  - `plugins/models/worker.ts` (models in a worker), `plugins/codemode/worker.ts`.

## Architecture

```text
browser ── /chord ── server host ── IPC ── worker host Conversation({ id })
                     catalog (table)        store: Durable (StoreStorage, owner "alex.durable")
                     StatusStore             + Files, + Drafts (phase 4)
                     Conversations (remote)  Chat { conversation } (remote, owner variant)
                     relays Chat → worker    harness object (base code, host lifetime)
```

- Conversation IDs are UUIDv7 strings chosen by the client (phase 4) or the server
  (this phase). Inside each worker, the conversation is Durable's
  `ROOT_CONVERSATION_ID`. Entry IDs stay Durable's numbers and are scoped to that
  worker.
- Subagents (phase 8) are child conversations inside the parent's worker.
- The scratch folder of a conversation without a project is
  `<home>/scratch/<conversation id>`, made by the server on create and removed on
  delete.

## Steps

### 3.1 Worker entry (`apps/backend/src/worker.ts`, base code)

Import only `@earendil-works/chord/workers/child` (no esbuild), as p2's
`src/hosts/worker.ts`:

```ts
workerMain(
  async ({ address, start, parent, plugins, onClose }, ctx) => {
    const init = start as WorkerInit; // { home, conversation, generation, cwd, scratch, model, thinking }
    const dir = conversationDirectory(init.home, init.conversation); // <home>/workers/conversation/<id>
    const store = await openHostStore(dir, ctx); // private dir + store.sqlite (0600)
    onClose((c) => store.close(c));
    const host = createHost({
      address,
      principal: {
        kind: "worker",
        conversation: init.conversation,
        generation: init.generation,
      },
      store,
      compression: nodeCompression,
      onError,
    });
    const liveness = new Liveness();
    onClose(async (c) => {
      liveness.stop();
      await host.close(c);
    });
    host.connect(parent, { principal: { kind: "server" }, trusted: true }, ctx); // first
    await plugins.load(
      host,
      {
        kind: "worker",
        core: [
          {
            name: "@alex/core",
            facet: workerCore(init, liveness, store, (fn, c) =>
              host.root(fn, c),
            ),
          },
          { name: "chord.app.files", facet: filesFacet(join(dir, "files")) },
        ],
      },
      ctx,
    );
    // Fail the start when the harness can't open (p2: hold HarnessHost until live or failed).
    const harness = (await host.registry(HarnessNative, ctx)).value;
    harness?.durable.resume();
    return { busy: liveness };
  },
  {
    hostPackages: WORKER_PACKAGES,
    redact: (e) => ({ message: redactHome(e) }),
    onError,
  },
);
```

- `WorkerInit` is JSON from the server's `start(address)` (3.3). It names the
  conversation's cwd, scratch flag, model, and thinking level, used only when the
  store is new.
- **`Liveness`** (copy p2's): a JSON watchable `{ activeCalls, viewers, durableTasks
  }`. The worker is idle when every count is zero.
  - `durableTasks` follows Durable's task graph (`observeTaskGraph`).
  - `viewers` counts holds of `Chat` (`host.references(Chat)`).
  - `activeCalls` wraps methods that start work.

### 3.2 The harness object (base code, `apps/backend/src/harness/`)

Move `agent/harness.ts`, `agent/registry.ts`, `agent/execution-env.ts`, and
`env/environments.ts` here, reshaped as p2's `openHarness`:

- Serve `HarnessHost`: a `local` type, empty params, host lifetime. Its `self.open`
  opens `Harness.open(await StoreStorage.open(store, "alex.durable", ctx), { models,
  registry, settings, env, identity: { attribution: null }, onReport }, ctx)`. Then
  `harness.root(ctx, { agent: { model, cwd, thinkingLevel } })` creates the root
  conversation on first start. The close is `harness.close`.
- It contributes the open harness to the native registry `HarnessNative`. Plugins
  read it with `harnessOf(self)()` at each use, never at module level.
- **Registries** (declared in `@alex/app/v1/worker`, served by the core worker facet):
  - `Extensions`: keyed, `Extension` by name. Plugins contribute
    `coding-tools`, `codemode`, `alex.core` (prompt sections), and `alex.titles`.
  - `HarnessConfig`: keyed; the providers plugin contributes `default: { models,
    settings }`.
  - `InputGates`: keyed; the resources plugin's first load must finish before the
    first submission.
- Durable's `registry` is a `RegistryReader` over `Extensions`, as p2's
  `durableRegistry`, without switches and tool access unless needed: `snapshot()`
  builds a registry from the current table; `subscribe` wakes Durable's scheduler on
  a change. A plugin reload therefore swaps tools for the next call.
- `models` and `settings` are functions read at each use (`() =>
  config.value.get("default")?.models()`).
- `env`: `({ cwd }) => new NodeExecutionEnv({ cwd })` with the current
  `env/environments.ts` behavior (local daemon for `listFiles`).
- Codemode's `CodemodeSandbox` is a native of the `codemode` plugin's worker object
  (`self.open`, closed with a drain), not of the harness. Its extension looks the
  sandbox up at each call.

### 3.3 Workers component (server, base code)

`apps/backend/src/hosts/conversation-workers.ts`, adapted from p2's
`session-workers.ts`:

- `createWorkers(host, Conversation, { kind: "worker", entry: worker.ts, execArgv
  (the server's own flags: conditions, strip-types), baseDir:
  <home>/cache/workers/conversation, compileCache: <home>/cache/node, authorize:
  (p) => p.kind === "owner" || p.kind === "server", principal, start, lock: (a) =>
  `alex:${realHome}:worker:${a.params.id}`, idleMs: () => 300_000, plugins,
  onOutput, onError })`.
- **`start(address)`**: reads the catalog row (missing or deleted → throw, which
  fails the start) and returns `WorkerInit`. It counts a generation per conversation,
  in memory, so stale reports from an older worker are ignored (p2's
  `generation`).
- **Crash policy** (p2's): restart a crashed running worker for its holders, at most
  5 times in 60 s per conversation. After that, or after a failed start, the state
  stays failed until `Conversations.retry({ id })` calls `workers.retry(address)`.
- `workers.state` (JSON watchable) feeds `StatusStore.running` and errors (3.5).
- Worker stdout and stderr go to `<home>/logs/conversation-<id>.log` (rotated at 1 MiB,
  one previous file), and the last stderr lines go into the error status.
- Start the build of the worker base right after listen (`workers.build()`), so the
  first open doesn't pay for it. Base code changes reach workers only on a server
  restart.

### 3.4 Catalog (server plugin `conversations`)

Table `alex.catalog:conversations`, keyed by conversation ID, in the server store:

| Column                      | Type                        | Notes                                                |
| --------------------------- | --------------------------- | ---------------------------------------------------- |
| `id`                        | str (key)                   | UUIDv7                                               |
| `title`                     | str                         | first line until the title job runs                  |
| `titleSource`               | `"auto"` \| `"user"`        |                                                      |
| `projectId`                 | opt str                     | kept after the project is removed                    |
| `cwd`                       | str                         | project path or scratch folder                       |
| `scratch`                   | bool                        |                                                      |
| `model`                     | opt json (`ModelSelection`) | mirror of the worker's, for the list and new workers |
| `thinking`                  | str                         |                                                      |
| `settled`                   | bool                        |                                                      |
| `createdAt`, `updatedAt`    | int                         | `updatedAt` = last activity                          |
| `lastAnswer`, `readThrough` | int                         | entry IDs, for unread (phase 4)                      |

Indexes: `by_updated` (`updatedAt`). `Conversations` (remote, `serverHost`, owner
variant):

- **State:** `list`, a live query (`self.query`) newest first, limit 500 (older
  rows load through `page({ after })`).
- **Methods:**
  - `create({ id?, projectId, model, thinking, content, requestId })`: validate,
    write the row, make the scratch folder, then call the worker's
    `Chat.send({ content, requestId, whenBusy: "steer" })` with
    `withoutAbortSignal(ctx)`. If that first send fails, delete the row and the
    folder (today's rule).
  - `rename({ id, title })`, `settle({ id, settled })`, `delete({ id })`,
    `retry({ id })`, `page({ after })`.
  - `report({ id, generation, title?, titleSource?, model?, thinking?, updatedAt?,
    lastAnswer? })`: worker principal only (`forbidden` otherwise). A report from an
    older generation is ignored.
- **Delete:**
  1. Remove the row.
  2. Call `workers.stop(address)`. A held worker is suspended, then stopped.
  3. Remove `<home>/workers/conversation/<id>` and the scratch folder (never a
     project folder).
  4. `host.revoke` isn't needed: holders see the type's object end.

  A deleted conversation can't be reopened: `start` refuses a missing row.
- **Reconcile:** at server start, every row's worker directory that is missing is
  fine (created on first start). Every worker directory without a row is removed.

### 3.5 Status (server plugin `status` and worker facet)

As p2's `plugins/status`:

- **Worker side:** follows `observeTaskGraph` and the live doc. When busy state or
  the step changes, it pushes `StatusStore.report({ conversation, generation,
  working, step, usage })`, awaited, inside the routine.
- **Server side:** `StatusStore` keeps a map in memory. `ConversationStatus` (remote,
  owner) exposes `statuses: Record<id, { running, working, step?, error? }>`,
  merged with `workers.state` (`running`, `failed` → `error`). The sidebar dot is
  `working`, `waiting`, or `settled`, from this plus the catalog's `settled`.

### 3.6 Chat (plugin `chat`, worker facet)

Contracts in `plugins/chat/contract.ts`:

- `Conversation { conversation }`: `local`, worker-side owner of the root
  conversation. It holds the derive over `harness.observeConversation(ROOT)`, shared
  by every viewer.
- `Chat { conversation }`: `remote`, `hostAddress: conversationHost`, owner variant.
  - **State:**
    - `view`: Durable's `ConversationView`, the window (newest 50, appends, back
      to 50 past 100).
    - `meta`: `{ title, titleSource, settled, model, thinking, cwd, projectId,
      scratch }`, from the catalog row through `WorkerInit` and reports, kept in a
      worker document `alex.conversation` (in the store, version 1).
    - `stats`: context tokens and cost, as p2's `ContextTally`.
  - **Methods:**
    - `send({ content, requestId, whenBusy?: "steer" | "followUp" })` →
      `{ submissionId }`. `content` is today's `UserContent`; `requestId` makes a
      retry admit once.
    - `withdraw({ submissionId })`.
    - `stop()`.
    - `continue()`.
    - `configure({ model?, thinking? })`.
    - `entries({ min?, max?, order?, limit? })` → page: today's `EntriesQuery`,
      for `ConversationTranscript`.
    - `rename({ title })`.
    - `settle({ settled })`.

  `rename`, `settle`, `configure`, and title changes update the worker document and
  report to the catalog, awaited, before answering.
- Port the conversation service's behavior from `agent/conversations.ts`:
  - Prompt template and `/skill:` expansion at admission (resources plugin, worker
    side). Built-ins `/model`, `/thinking`, `/settle`, and `/rename` win.
  - Steer vs follow-up, withdraw, continue, and abort.
  - A model that isn't available fails with `PluginError("model_unavailable")`.
- The view's Alex document is no longer merged into `docs`: `meta` is its own state
  member.
- Titles (plugin `titles`, worker facet): contribute `AlexTitles` to `Extensions`.
  The task writes the worker document and reports to the catalog.

### 3.7 Providers, resources, codemode, coding tools (worker facets)

- `providers/worker.ts`: opens `FileCredentials(<home>/auth.json)` and pi-ai `Models`
  with it, as a native, and contributes `HarnessConfig.default`. Settings come from
  the server's `Settings` through a reference (`self.get(SettingsView, {})`, a
  server `remote` the worker principal may hold) and are read at each use: add a
  `worker` variant to `Settings` (state `values` only), and adapt the values with
  `agentSettings(() => values)` from `agent/registry.ts`.
- `resources/worker.ts`: the resource loader (context files, skills, prompt
  templates) for the conversation's cwd (`null` for scratch). It contributes
  `alex.core`'s sections to `Extensions` and an `InputGate` for the first load.
- `coding-tools/worker.ts`: contributes pi-durable's coding tools with
  `createNodePhotonImages` and the bash `afterTool` hook that copies
  `structuredOutput` into `details`.
- `codemode/worker.ts`: the sandbox native (256 MiB) and the codemode extension.

### 3.8 Web app

- `useConversationList`: `useHold(Conversations, {})`, `useWatch(ref?.list)`, plus
  `useHold(ConversationStatus, {})` for dots. The project filter and title search
  stay client-side until phase 5.
- `useReplica` becomes:
  1. `useHold(Chat, { conversation: id })`.
  2. `useWatch(chat?.view)`, `useWatch(chat?.meta)`, `useWatch(chat?.stats)`.
  3. `ConversationTranscript` over `chat.entries` for paging and gaps
     (`transcript-loader.ts` calls `chat.entries`).
- `ref.state` drives the conversation page's loading and error states:
  - `failed` shows the worker error with **Retry** (`Conversations.retry`).
  - `ended` is "Conversation deleted".
- Delete `lib/socket.ts`, `lib/view-store.ts`, `features/conversations/api.ts`, and
  every fetch to `/api`. `ConnectionBanner` reads the Chord link state.
- Imports of `@alex/protocol` become imports of plugin contracts (`@alex/chat`
  types come from `plugins/chat/contract.ts`, imported by relative path from the web
  app through a `paths` alias `@plugins/*` → `../backend/plugins/*`). Contracts
  import only `@alex/app/v1` and pi-schema, so they are browser-safe.

### 3.9 Delete

`agent/` (whatever 3.2 didn't move), `env/`, `projects/scratch.ts` (moved to the
`conversations` plugin), `testing/test-app.ts` (legacy test metadata), the web app's
`lib/api.ts` request helper (keep `errorMessage`), and `packages/protocol` (and its
workspace entry). Phase 2 already removed the legacy projects store, settings store,
`ProjectError`, and the `resources/` re-exports. Update
`README.md`, `apps/web/README.md`, and `docs/architecture.md`, including the API
findings: `StoreStorage` owner name, `resume()` after load, and IDs scoped per
worker.

## Tests

- **Workers** (`node:test`, a temporary home, the faux provider, real forks):
  - The first `Chat` hold starts a worker; releasing it stops the worker after
    `idleMs` (set to 300 ms in tests).
  - A busy worker (a run in progress) isn't stopped while idle-timed-out.
  - A crash during a run: the worker restarts and Durable resumes the run.
  - 6 crashes in a minute leave it failed; `retry` starts it.
  - A failed start (catalog row missing) fails the hold; nothing forks.
  - Two conversations run in two processes (check the reported pid).
- **Catalog:**
  - `create` then the list shows the row.
  - A failed first send removes it.
  - `rename`, `settle`, and title reports update the row; a report with a stale
    generation is ignored.
  - `delete` removes the row, the worker directory, and the scratch folder, and
    never the project folder.
- **Chat:** port `agent/conversations.test.ts`, `agent.e2e.test.ts`, and
  `codemode.test.ts` to `Chat` through a client host on a memory link to the server.
  Cover send, steer, follow-up, withdraw, stop, continue, configure, the window plus
  paging (`ConversationTranscript` over `entries`), and late join.
- **Reload safety:** one test edits a plugin file (`titles`), builds, rolls out
  (server, then workers), and checks that a running conversation keeps streaming
  and the next title uses the new code. Phase 6 adds the UI.
- **Web:** port `selectors.test.ts` and `transcript-loader.test.ts` to the new
  shapes.

## Acceptance

- `ps` shows one Node process per open conversation, and an idle one goes away after
  5 minutes.
- `rg "@alex/protocol|/api/" apps --glob '!**/node_modules/**'` finds nothing.
- A fresh `ALEX_HOME` has no `durable.sqlite` and no `alex.sqlite`.
- Manual: create two conversations, run both at once, kill one worker's process
  (`kill -9`), and see it restart and resume. Delete one and check that its directory
  is gone.
- All four checks pass.

## Commits

1. `feat(workers): conversation worker host with the Durable harness on its store`
   (3.1–3.3, plus a test-only plugin).
2. `feat(conversations): server catalog and status` (3.4–3.5).
3. `feat(chat): conversation contracts in workers` (3.6–3.7).
4. `feat(web): conversations over Chord` (3.8).
5. `refactor: remove the old conversation code and the protocol package` (3.9).
