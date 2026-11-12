# Phase 1: upgrade to 1.5.2

Depends on: nothing. Unblocks: phase 2.

## Goal

Every `@earendil-works/*` package is pinned at exactly `1.5.2`, the code compiles
against Chord v2's root, and behavior is unchanged. No new features.

## Why it is its own phase

1.5.1 moved Chord v1 out of the root (`@earendil-works/chord` now exports v2) and
moved `JsonValue` and the watch types to subpaths. Durable 1.5.1 changed
`Storage.commit`. Landing the bump alone keeps phase 2's diff about the new
architecture, not about renamed imports.

## Steps

1. In `apps/backend/package.json`, `apps/web/package.json`, and
   `packages/protocol/package.json`, set `@earendil-works/chord`, `pi-ai`,
   `pi-codemode`, `pi-durable`, `pi-env`, and `pi-schema` to `1.5.2` exactly.
   Run `npm install` and commit the lockfile with the change.
2. Fix imports from the Chord root that moved:
   - `JsonValue`: `@earendil-works/chord/json`
     (`apps/web/src/features/conversations/schemas.ts`,
     `apps/backend/src/agent/index.ts`, `packages/protocol`).
   - `WatchCall`, `WatchHandle`, `WatchEnd`: `@earendil-works/chord/watch`
     (`apps/backend/src/agent/index.ts`, `apps/backend/src/socket/hub.ts`).
   - `context`, `delta`, `sqlite` subpaths are unchanged.
   - Find the rest with
     `rg "from \"@earendil-works/chord\"" apps packages`.
3. Read the 1.5.1 and 1.5.2 sections of each changelog in
   `node_modules/@earendil-works/*/CHANGELOG.md`, especially:
   - **Durable 1.5.1:** `Storage.commit(batches, receive, context)` (Alex uses
     `openNodeSqliteStorage`, so nothing to change unless a test fakes storage);
     per-conversation compaction settings; `Tx.submission(id)`.
   - **pi-ai 1.5.2:** `openai-completions` omits `"tools": []`. Alex's providers
     are Anthropic and OpenAI responses, so expect no change.
     Fix anything that breaks typecheck or tests. Don't adopt new features here.
4. Update `docs/architecture.md`: "pinned at exactly `1.5.0`" becomes `1.5.2`,
   and the "API findings (1.5.0)" heading becomes `(1.5.2)`. Check that each finding
   still holds (for example, `resume()` is sync and watch listeners are async) by
   reading the installed sources, and fix any that changed.

## Out of scope

Any Chord v2 host, contract, or plugin code. Removing Fastify. Those are phase 2.

## Acceptance

- `rg "1\.5\.0" apps packages --glob '*.json' --glob '!**/node_modules/**'` finds no
  pi package.
- `npm run format:check`, `npm run typecheck`, `npm test`, and `npm run build` pass.
- Manual: `npm run dev`. Send a message, watch it stream, reload the page, rename,
  settle, and delete a conversation.

## Commit

One commit: `chore: upgrade pi packages to 1.5.2`.
