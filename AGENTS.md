# Repository rules

Read `docs/architecture.md` before you change code. Work on `main` in coherent,
tested commits.

## Before every commit

1. Update the docs only when you change something that the code can't show.
   Put a rule that the owner relies on in `docs/behavior.md`, structure across
   files in `docs/architecture.md`, and stored data in `docs/storage.md`.
   Don't document layout, styling, or anything that one file makes clear.
   Write short bullets, and add a reason only when it isn't obvious.
2. Run `npm run format`. The root Oxlint and Oxfmt configs cover the whole
   repository, including Markdown. Don't add other formatters. Don't
   hand-format generated files, lockfiles, or build output.
3. Run `npm run format:check`, `npm run typecheck`, `npm test`, and
   `npm run build`.

## Code

- Put new behavior in a plugin under `apps/backend/plugins/<feature>/`, or in
  the `chat` plugin. Change `apps/backend/src/` only for host wiring, harness
  registries, or helpers that several plugins share through `@alex/app/v1`.
- Outside plugins, only host wiring in `apps/backend/src/` may import a
  plugin's contract. The web app imports contracts and two pure modules,
  `reviews/prompt` and `artifacts/frame`. Lint enforces the imports between
  plugins.
- Don't add compatibility layers to code. Migrate the callers and delete the
  old API in the same change.
- Stored data always migrates. See [Stored data](#stored-data).
- Validate input with contract schemas at the boundary, and then trust the
  internal types. Use `invalid`, `forbidden`, and `domainError` with a code
  from the `ErrorCode` union.
- Call `requireOwner(principal)` in owner factories, and wrap owner methods
  with `ownerMethods`.
- Serve a contract that workers and owners share with ticks and `grantBy`.
  Narrow its references with `granted` or `expectGranted`.
- In a method that forwards a worker report, take the conversation ID and the
  generation from the worker's principal.
- Keep plugins safe to reload:
  - Keep caches and natives in objects (`self.open`), not in module scope.
  - Read registries at each use.
  - Follow native state with `self.follow`.
  - Pass `withoutAbortSignal(ctx)` when a method opens a root.
  - Don't use `import.meta`, `__dirname`, or top-level `await` in plugins. Use
    `pluginFile`.
- Say "conversation", not "thread".
- Don't query Durable's private tables.
- In the web app, make instant edits with Solid's `action` and
  `createOptimistic` or `createOptimisticStore`, as `state/conversation.ts`
  does.
- Send messages through `state/outbox.ts`. Create conversations with
  `createStart` in `data/start.ts`. The new-conversation page uses it through
  `state/new-conversation-draft.ts`.

## Stored data

The owner's `ALEX_HOME` holds real data. Every commit must open a home that any
earlier commit wrote. Read `docs/storage.md` before you change anything that
reaches disk: Chord tables and `json(...)` columns, persisted states, Durable
docs including `ChatMeta`, tasks, entry data, files in `ALEX_HOME`, or
`localStorage`.

- Raise the version with every shape change, including removals. Write a
  `migrate` that handles every older version. Versions never go down.
- Never edit a version that is on `main`. Add the next version with
  `evolveTable` or a new `version`, and keep the earlier definitions.
- Never rename a table, the `local(...)` object that owns stored data, a
  state, a doc kind, a task, or an entry kind. Ask the owner first.
- Durable entries can't be rewritten, so readers accept every shape ever
  written.
- Only derived data such as `search.sqlite` may reset, through its
  `SCHEMA_VERSION`.
- Update the inventory in `docs/storage.md`. In the commit message, say how
  the stored data migrates.

## Tests

- Write backend tests with `node:test`, tsx, and temporary homes, in
  `apps/backend/test/<area>/`. Put fixtures in `test/support/`. Never put
  tests in a plugin folder.
- Write web tests with Vitest, beside the module. Component tests use jsdom in
  `apps/web`.
- Prefer integration tests. Add at most one test for each user-visible
  behavior. Extend the existing scenario before you add a new one.
- Test Alex, not pi-ai, Chord, or Git.
- Don't test markup or styling. A component test covers one behavior that
  would hurt if it broke, such as a destructive confirmation, keyboard
  selection, or state that must survive a change.
- Add a regression test when a bug could come back silently and cost
  something, such as lost data, a stuck restart, or a security hole.
- Use pi-ai's faux provider. Never call real model APIs in tests.
- Don't sleep to guess when work is ready. Use the faux gate, `until` on a
  Chord value, or a configurable interval for behavior that depends on time.
- Never make the suite faster by weakening it. Don't delete assertions, skip
  tests, raise timeouts, or move coverage out of `npm test`. When you remove a
  redundant test, name the remaining coverage for each behavior in the commit
  message.

## pi packages

- Alex compiles against 1.8.0 in `node_modules/@earendil-works/`. Check
  signatures in each package's `dist/**/*.d.ts`.
- `../pi` may hold a newer pi checkout. Use it for docs, examples, and the p2
  reference app. Never edit it or import from it.
- To read a file as released in 1.8.0, run
  `git -C ../pi show 867444aa6:<path>`.
- When you copy a small file from p2, add a header such as
  `Adapted from pi/apps/p2/<path> (MIT)`. The license is in
  `third-party/pi.LICENSE`.
