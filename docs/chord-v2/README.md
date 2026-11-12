# Chord v2 migration

Alex moves onto Chord v2 (`@earendil-works/chord` 1.5.2) as a set of Chord plugins,
with one worker process per conversation, and takes the patterns that work in p2,
a pi durable UI built on Chord v2. Each phase file below is a self-contained spec
for an implementing agent.

The migration is allowed to break `main` between phases: Alex has no users to keep
running. Each commit still passes the four checks.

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

## Phases

Phase 1 is implemented in `e3680ad`. Phase 2 is implemented: all four checks pass,
and headless Chromium verified sign-in, static/PWA loading, device links and
revocation, Vite proxying, and narrow layouts. Real-provider and physical-phone
checks remain unverified. See [architecture](../architecture.md) for the installed
1.5.2 constraints (device-keyed owner views, the public page gate, and the API
package symlink). Phase 3 is implemented in five commits: worker hosts, catalog/status, worker chat,
web integration, and legacy cleanup. The four checks pass. Real-fork faux-provider
tests cover worker lifecycle, crash recovery/limits, chat/tools, and explicit titles
rollout; headless Chromium verified a worker transcript, reload/late join, and a
narrow viewport. See architecture for the 1.5.2 `retryWorker` and optional-hold
constraints. Phase 4 is implemented in five commits: outbox, client-chosen IDs,
optimistic updates, server drafts, and unread marks (with page state). Review
fixes followed: idempotent concurrent creates, outbox reconciliation by request
ID, revision-based draft sync, and scroll restoration in paged history. The four
checks pass. Phase 7 still has to run the browser acceptance checks (sending with
the backend stopped, a draft typed on one device showing on another), and it
inherits two deferred improvements: hook tests over real contracts and one
delivery coordinator per conversation (see
[phase 7](phase-7-e2e.md#deferred-from-phase-4)). Phase 5 is implemented in two
commits: the FTS index fed by workers, and sidebar search. Clearing the index
changes its epoch, so a catch-up already running can't advance a fresh cursor.
Review fixes followed: the rebuild never stops a worker in use (a brief idle
timeout instead), search reads the whole catalog with the project scope applied
before the limit, results carry their conversation's metadata, a hit near the
start leaves no false "load earlier", and the cursor advances per page. Headless Chrome verified a
search with every worker stopped, opening an old hit, the rebuild's progress, and
a narrow sidebar; the four checks pass.

| #   | Phase                                                 | Depends on               | Outcome                                                                                                        |
| --- | ----------------------------------------------------- | ------------------------ | -------------------------------------------------------------------------------------------------------------- |
| 1   | [Upgrade to 1.5.2](phase-1-upgrade.md) — done         | none                     | Every pi package pinned at 1.5.2; behavior unchanged                                                           |
| 2   | [Chord server and sign-in](phase-2-server.md) — done  | 1                        | Chord host, store, HTTP, plugins, owner sign-in; Fastify and old routes removed (conversations broken until 3) |
| 3   | [Conversations in workers](phase-3-workers.md) — done | 2                        | One worker per conversation; chat over contracts; old socket and databases gone                                |
| 4   | [UX patterns from p2](phase-4-ux.md) — done           | 3                        | Outbox, client-chosen IDs, optimistic updates, server drafts, unread marks                                     |
| 5   | [Full-text search](phase-5-search.md) — done          | 3                        | FTS5 index on the server fed by workers; sidebar search                                                        |
| 6   | [Hot reload](phase-6-reload.md)                       | 3                        | "Apply changes" and `npm run reload`                                                                           |
| 7   | [Browser end-to-end tests](phase-7-e2e.md)            | 4 (5, 6 for their tests) | Playwright, seven paths                                                                                        |
| 8   | [Roadmap on the new base](phase-8-roadmap.md)         | 3–6                      | Compaction, settings, fork, subagents, gates, git, terminals, SSH, uploads                                     |

```text
1 ─▶ 2 ─▶ 3 ─┬─▶ 4 ─┐
             ├─▶ 5 ─┼─▶ 7
             ├─▶ 6 ─┘
             └────────▶ 8 (each item after 3; fork after 4)
```

Phases 4, 5, and 6 are independent of each other once 3 is done. Phase 7 starts after
4 and adds the search and reload tests once 5 and 6 land.

## Decisions

| Topic             | Decision                                                                                                                    |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------- |
| HTTP              | Chord `http` (`createHttp`). Fastify is removed.                                                                            |
| Structure         | Chord plugins wired directly (`createPlugins`, `createWorkers`, `workerMain`), as p2 does. Not the app kit's `startServer`. |
| Workers           | One worker process per conversation, each with its own store and Durable harness.                                           |
| Hot reload        | Reload-safe code from phase 2; manual "Apply changes" in phase 6; never on save.                                            |
| Sign-in           | Alex's own, owner only, in base code: owner key, one-time owner links, a signed cookie per device, QR "Add a device".       |
| Network reach     | Outside the app. Tailscale or any HTTPS proxy forwards to `127.0.0.1`.                                                      |
| Identities        | `owner` (per device), `server`, `worker`. Anonymous requests get only the sign-in page.                                     |
| Names             | API `@alex/app/v1`. Contracts in each plugin's `contract.ts`. `packages/protocol` is removed.                               |
| Credentials       | p2's approach: `<ALEX_HOME>/auth.json` under a cross-process file lock.                                                     |
| Fork              | A new conversation and worker; its history is copied into the new store.                                                    |
| Contract versions | No backward compatibility: a page reloads when the server's contracts change.                                               |
| Worker limits     | p2's: idle stop after 5 minutes, at most 5 crash restarts a minute, then wait for Retry.                                    |
| Search            | Full text: FTS5 on the server, fed by workers.                                                                              |
| UI                | Ours stays (Vite, React, Tailwind, shadcn). Chord supplies only data hooks.                                                 |
| Data              | Greenfield. No migration; `ALEX_HOME`'s layout changes freely.                                                              |
| Branching         | Work on `main`, in increments that pass `format:check`, `typecheck`, `test`, `build`.                                       |

## Target layout

```text
apps/backend/
  src/                     base code: restarts the server when changed
    server.ts              start: home, lock, store, host, http, plugins, workers, listen
    worker.ts              worker entry (workerMain)
    app/v1/                the @alex/app/v1 API package's modules (index, node, server, worker)
    auth/                  owner key, links, sessions, authenticator, sign-in page
    hosts/                 host kinds, identities, store helpers, workers component
    harness/               the worker's Durable harness object and its registries
    web/                   routes serving apps/web/dist
  plugins/                 one folder per feature: package.json, contract.ts, server.ts, worker.ts
  package.json             workspaces: plugins are not npm workspaces (Chord builds them)
apps/web/                  Vite app, a Chord client
packages/app/              @alex/app: the API package (exports map to apps/backend/src/app/v1)
```

`packages/app` exists so `@alex/app/v1` resolves the same way for plugins, the web
app, and tests (Chord's plugin authoring guide: "An app's API is a package"). Its
`exports` point into `apps/backend/src/app/v1/*.ts`; it has no code of its own.

## `ALEX_HOME`

```text
<ALEX_HOME>/              0700
  owner-key               0600  signs session cookies
  owner-revoked.json      0600  revoked device sessions
  auth.json               0600  provider credentials (pi's shape), file-locked
  server/store.sqlite     0600  catalog, projects, settings, devices
  server/search.sqlite    0600  FTS5 index (derived; phase 5)
  server/files/                 the server's Files
  workers/conversation/<id>/
    store.sqlite          0600  Durable (StoreStorage) + the worker's own tables
    files/                      the worker's Files
  scratch/<id>/                 cwd of a conversation without a project
  cache/workers/conversation/   the worker base (rewritten at each start)
  cache/node/                   Node's compile cache for workers
  AGENTS.md, skills/, prompts/  global resources (unchanged)
```

## Shared rules for every phase

- Read `AGENTS.md` and `docs/architecture.md` first. Before each commit run
  `npm run format:check`, `npm run typecheck`, `npm test`, `npm run build`.
- Check every Chord, Durable, or pi-ai API against
  `node_modules/@earendil-works/*`, not memory (see [The pi repository](#the-pi-repository)).
- Method conventions: methods that should feel instant await their own effects;
  long work is a job; state outside Chord is followed with `self.follow`, never
  copied by a listener; a root opened inside a method takes
  `withoutAbortSignal(ctx)`; validation lives in contract schemas.
- Tests never call real model APIs: pi-ai's faux provider only.
- Update `README.md`, `apps/web/README.md`, and `docs/architecture.md` in the phase
  that changes the behavior they describe.
- When this migration is done, `docs/architecture.md` becomes the single source,
  and this folder is deleted.
