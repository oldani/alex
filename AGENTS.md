# Repository rules

Read `docs/architecture.md` before you change code. Planned work is in
`docs/roadmap.md`. Work on `main` in coherent, tested commits.

## Before every commit

1. Update the doc that describes the behavior you changed.
2. Run `npm run format`. It uses the root `biome.json`, including for Markdown.
   Don't add other formatters. Don't hand-format generated files, lockfiles,
   build output, or the vendored shadcn files in `apps/web/src/components/ui/`.
3. Run `npm run format:check`, `npm run typecheck`, `npm test`, and
   `npm run build`.

## Code

- Put new behavior in a plugin under `apps/backend/plugins/<feature>/`, or in
  the `chat` plugin. Change `apps/backend/src/` only for host wiring or harness
  registries.
- Plugins import only `@alex/app/v1`, their declared host packages, and their own
  files. Import shared schemas from `@alex/app/v1`, not another plugin's contract.
- Don't add old-data migrations or compatibility layers.
- Validate input with contract schemas at the boundary, then trust internal
  types. Use `invalid`, `forbidden`, and `domainError` with a code from the
  `ErrorCode` union.
- Call `requireOwner(principal)` in owner factories and wrap owner methods with
  `ownerMethods`. In a method that forwards a worker report, take the
  conversation ID and generation from the worker's principal.
- Keep plugins safe to reload: caches and natives live in objects (`self.open`),
  not module scope. Read registries at each use. Follow native state with
  `self.follow`. Pass `withoutAbortSignal(ctx)` when a method opens a root. No
  `import.meta`, `__dirname`, or top-level `await` in plugins. Use `pluginFile`.
- Say "conversation", not "thread". Don't query Durable's private tables.
- In the web app, use `useOptimisticCall` for instant edits, `outbox.ts` to send
  messages, and `conversation-start.ts` to create conversations.

## Tests

- Backend: `node:test` with tsx and temporary homes, in `apps/backend/test/<area>/`
  with fixtures in `test/support/`. Never put tests in a plugin folder. Web:
  Vitest beside the module, with happy-dom for components.
- Prefer integration tests. Test each path once, test Alex rather than its
  libraries, and skip cases that won't happen in practice.
- Use pi-ai's faux provider. Never call real model APIs in tests.

## pi packages

- Alex compiles against 1.5.2 in `node_modules/@earendil-works/`. Check
  signatures in each package's `dist/**/*.d.ts`.
- `../pi` may hold a newer pi checkout. Use it for docs, examples, and the p2
  reference app, but never edit it or import from it. To read a file as released
  in 1.5.2, run `git -C ../pi show b4afdddf4:<path>`.
- When you copy a small file from p2, add a header such as
  `Adapted from pi/apps/p2/<path> (MIT)`. The license is in
  `third-party/pi.LICENSE`.
