# Repository rules

Read `docs/architecture.md` before you change code. Work on `main` in coherent,
tested commits.

## Before every commit

1. Update the doc that describes what you changed: user-visible behavior in
   `docs/behavior.md`, structure (processes, ownership, data, plugins) in
   `docs/architecture.md`, stored data in `docs/storage.md`.
2. Run `npm run format`. Root Oxlint and Oxfmt configs cover the repository,
   including Markdown formatting. Don't add other formatters. Don't hand-format
   generated files, lockfiles, or build output.
3. Run `npm run format:check`, `npm run typecheck`, `npm test`, and
   `npm run build`.

## Code

- Put new behavior in a plugin under `apps/backend/plugins/<feature>/`, or in
  the `chat` plugin. Change `apps/backend/src/` only for host wiring, harness
  registries, or helpers that several plugins share through `@alex/app/v1`.
- A plugin imports `@alex/app/v1`, its declared host packages, its own files,
  and another plugin's `contract.ts`, nothing else of another plugin. Lint
  enforces it. Host wiring in `apps/backend/src/` may import a plugin's
  contract; nothing else in `src/` imports plugin code. The web app imports
  contracts, plus the pure modules `reviews/prompt` and `artifacts/frame`.
- Don't add compatibility layers to code. Migrate callers and delete old APIs
  in the same change.
- Stored data always migrates. See [Stored data](#stored-data).
- Validate input with contract schemas at the boundary, then trust internal
  types. Use `invalid`, `forbidden`, and `domainError` with a code from the
  `ErrorCode` union.
- Call `requireOwner(principal)` in owner factories and wrap owner methods with
  `ownerMethods`. Serve a contract that workers and owners share with ticks and
  `grantBy`, and narrow references with `granted` / `expectGranted`. In a method that forwards a worker report, take the
  conversation ID and generation from the worker's principal.
- Keep plugins safe to reload: caches and natives live in objects (`self.open`),
  not module scope. Read registries at each use. Follow native state with
  `self.follow`. Pass `withoutAbortSignal(ctx)` when a method opens a root. No
  `import.meta`, `__dirname`, or top-level `await` in plugins. Use `pluginFile`.
- Say "conversation", not "thread". Don't query Durable's private tables.
- In the web app, make instant edits with Solid's `action` and
  `createOptimistic` (or `createOptimisticStore`), as `state/conversation.ts`
  does. Send messages through `state/outbox.ts`, and create conversations with
  `createStart` in `data/start.ts` (the new-conversation page uses it through
  `state/new-conversation-draft.ts`).

## Stored data

Alex is no longer greenfield: the owner's `ALEX_HOME` holds real data, and
every commit must open a home that any earlier commit wrote. Read
`docs/storage.md` before you change anything that reaches disk: Chord tables
and `json(...)` columns, persisted states, Durable docs (including `ChatMeta`),
tasks, entry data, files in `ALEX_HOME`, or `localStorage`.

- Raise the version with every shape change, including removals, and write a
  `migrate` that handles every older version. Versions never go down.
- Never edit a version that is on `main`. Add the next one with `evolveTable`
  or a new `version`, and keep the earlier definitions.
- Never rename a table, the `local(...)` object that owns stored data, a state,
  a doc kind, a task, or an entry kind. Ask the owner first.
- Durable entries can't be rewritten: readers accept every shape ever written.
- Only derived data (`search.sqlite`) may reset, through its `SCHEMA_VERSION`.
- Update the inventory in `docs/storage.md`, and say in the commit message how
  the stored data migrates.

## Tests

- Backend: `node:test` with tsx and temporary homes, in `apps/backend/test/<area>/`
  with fixtures in `test/support/`. Never put tests in a plugin folder. Web:
  Vitest beside the module, with jsdom in `apps/web`
  for components.
- Prefer integration tests. Add at most one test for each user-visible
  behavior; extend the existing scenario before adding a new one. Test Alex,
  not pi-ai, Chord, or git.
- Don't test markup or styling. A component test covers one behavior that
  would hurt if it broke, such as destructive confirmation, keyboard
  selection, or keeping state across a change.
- Add a regression test when a bug could recur silently and cost something:
  lost data, a stuck restart, or a security hole.
- Use pi-ai's faux provider. Never call real model APIs in tests. Don't sleep
  to guess when work is ready: use the faux gate, `until` on a Chord value,
  or a configurable interval for behavior that depends on time.
- Never speed up the suite by weakening it: don't delete assertions, skip
  tests, raise timeouts, or move coverage out of `npm test` to make it faster.
  When removing a redundant test, name the surviving coverage for each
  behavior in the commit message.

## pi packages

- Alex compiles against 1.8.0 in `node_modules/@earendil-works/`. Check
  signatures in each package's `dist/**/*.d.ts`.
- `../pi` may hold a newer pi checkout. Use it for docs, examples, and the p2
  reference app, but never edit it or import from it. To read a file as released
  in 1.8.0, run `git -C ../pi show 867444aa6:<path>`.
- When you copy a small file from p2, add a header such as
  `Adapted from pi/apps/p2/<path> (MIT)`. The license is in
  `third-party/pi.LICENSE`.
