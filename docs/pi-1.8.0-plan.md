# Plan: upgrade Alex from Pi 1.6.1 to Pi 1.8.0

For the agent that implements the upgrade. Read `AGENTS.md`,
`docs/architecture.md`, `docs/storage.md`, and `docs/pi-1.8.0-handoff.md`
first. The handoff lists what changed. This plan says what to do about it, in
what order, and how to prove it works.

**Release reference.** Pi `1.8.0` is commit `867444aa6` in `../pi`. That
checkout's HEAD is newer: it has Chord protocol 5, which 1.8.0 doesn't. Always
read Pi sources as released, with `git -C ../pi show 867444aa6:<path>`. After
the install, the source of truth for signatures is
`node_modules/@earendil-works/*/dist/**/*.d.ts`. All 1.8.0 packages are on
npm.

## 0. Ground rules for this upgrade

1. **Don't change the running Alex's `node_modules`.** The Alex that runs this
   conversation runs from this checkout. Chord's wire protocol moves from 1 to 4. Running `npm install` here would let processes started later (worker
   bases, plugin builds, the pi-env daemon, the web build) load 1.8.0 while the
   server still speaks protocol 1. Do the work in a separate git worktree with
   its own `node_modules`. Ask the owner to start the implementing conversation
   with **New worktree**, or run
   `git worktree add ../alex-pi-1.8.0 -b pi-1.8.0 main`. Don't call
   `apply_changes` at any point. Deployment is a separate owner step
   (section 10).
2. **One coherent upgrade commit.** The dependency bump, the variant→tick
   migration, and the protocol change can't compile separately, so land them
   together, as the 1.6.0 and 1.6.1 upgrades did (`0566004`, `eb44e91`). WIP
   commits on the branch are fine; squash them before main. Optional work in
   section 11 goes in later commits, or stays out.
3. **No compatibility layers** (AGENTS.md). Delete `expectVariant`,
   `inVariant`, web2's `owner()` cast, and `Held` uses. Don't alias them.
4. **Don't commit** `docs/pi-1.8.0-handoff.md` or this plan. Put what was
   verified in the commit message and in `docs/storage.md`.

## 1. Dependencies

- Pin `1.8.0` exactly, wherever each package appears now:
  - `apps/backend/package.json`: `chord`, `pi-ai`, `pi-codemode`,
    `pi-durable`, `pi-env`, `pi-mcp`, `pi-schema`.
  - `apps/web/package.json` and `apps/web2/package.json`: `chord`,
    `pi-durable`, `pi-schema`.

  All three must move together: the browser apps compile backend contracts
  through the `@plugins/*` alias and `@alex/app/v1`, so a mixed set gives two
  Chords.

- Run `npm install` in the worktree, then check for one aligned set:
  `npm ls @earendil-works/chord @earendil-works/pi-durable @earendil-works/pi-telemetry @earendil-works/pi-schema`.
  `pi-durable` adds a new transitive dependency, `@earendil-works/pi-images`
  (0.1.1, WASM). Chord's peer ranges (`esbuild ^0.28.2`, `ws ^8.21.0`,
  `react ^19.3.0`) already match.
- `AGENTS.md` → "pi packages": change `1.6.1` to `1.8.0` and `ef4a1cfcc` to
  `867444aa6`.
- Then run `npm run typecheck` and `npm run web2:check` (typecheck part) to get
  the full list of compiler errors. Most of the sections below fix those
  errors.

## 2. Shared API: `apps/backend/src/app/v1/` (also `packages/app/v1`, a symlink)

Plugins can't import `@earendil-works/chord` at runtime: it isn't a host
package. They need everything below from `@alex/app/v1`.

**`index.ts`**

- Re-export `defineDocument` in place of `defineState`. Add `listOf`,
  `whileFollowed`, `allow`, and `deny`, plus the types `TickName` and
  `CurrentTicks` if the helpers need them.
- `ConversationWorker`: drop `variants: { server: {} }`. It has no members.
  Raise its version to 2.
- Update the `ownerOnly` and `ownerMethods` comments, which say "owner
  variant".

**`refs.ts`.** Replace `expectVariant` and `inVariant` with helpers adapted
from p2 (keep the `Adapted from … (MIT)` header). Use these sources:
`git -C ../pi show 867444aa6:apps/p2/src/runtime/chord.ts` (lines 80–105) and
`…:apps/p2/src/runtime/refs.ts` (lines 95–170).

- `grantBy(fn)`: an `admit` that grants the ticks `fn(principal, params)`
  names.
- `notGranted` and `ungranted(names)`: implementations a factory returns for
  ticked members its principal never gets.
- `With<R, M>`, plus `live(ref)`, `granted(ref, ...members)` (live, and every
  member granted, else `undefined`), and `expectGranted(ref, ...members)`
  (throws `forbidden`).

`granted` replaces `inVariant`, and `expectGranted` replaces `expectVariant`.
Keep `inVariant`'s meaning: a reference that is still loading returns
`undefined`, never throws. `refs.ts` is imported by both browser apps, so keep
it free of Node imports.

## 3. Contracts: variants → one shape, ticks for mixed audiences

Pi's rule for a contract that had variants: start a new history base. Raise its
version and add no `accepts` (Alex has none today). Every Alex remote contract
had variants, so **all 26 raise their version by one**. Give each doc comment
the reason: "N: a new base (ticks replaced variants; older versions are
refused, their pages reload)."

- **Owner-only contracts** don't need ticks. Every member is there for anyone
  admitted, and the factory keeps its principal check (`requireOwner`, or
  owner-or-server for `Chat`), so the behavior stays the same. These factories
  return members directly: no `{ variant, members }`.
- **Mixed contracts** declare ticks `owner` and `worker`, and serve with
  `{ admit: grantBy((p) => isOwner(p) ? ["owner"] : p.kind === "worker" ? ["worker"] : []) }`.
  - The factory signature becomes `(params, principal, admitted, self)`.
  - The factory returns **every** member:
    - A method that a granted tick gives: its implementation.
    - A state member that a granted tick gives: a builder (`() => watchable`).
      Create derives and follows eagerly in the factory and return them from
      the builder. Don't call `self.derive` inside a builder (see p2's
      `status/server.ts`).
    - A member the principal never gets: `notGranted`.
  - Keep throwing `forbidden` for any other principal: nobody else gets one.
- Export each tick's member list from the contract as a `const` tuple, for
  example `export const CONVERSATIONS_OWNER = [...] as const`. Use it in both
  `ticks` (`gives` must be a literal tuple) and in `granted()` /
  `expectGranted()` calls. Optionally export a view type
  (`With<Reference<typeof X>, (typeof X_OWNER)[number]>`), as p2's
  `McpOwnerView` does.
- A name is either a member or a tick across the whole history. No contract
  has a member named `owner` or `worker` today; keep it that way.

| Contract (file)                                               | Version      | New shape                                                                                                                                                                                                                                                                                          |
| ------------------------------------------------------------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `alex.conversation-worker` (`src/app/v1/index.ts`)            | 1 → 2        | No members. Factory in `src/harness/core.ts` stays server-only and returns `{}`.                                                                                                                                                                                                                   |
| `alex.conversation-artifacts` (`artifacts`)                   | 1 → 2        | Owner-only.                                                                                                                                                                                                                                                                                        |
| `alex.chat` (`chat`)                                          | 3 → 4        | Owner-only. The factory still lets the `server` principal in (it relays an owner's create).                                                                                                                                                                                                        |
| `alex.transcript` (`chat`)                                    | 1 → 2        | Owner-only.                                                                                                                                                                                                                                                                                        |
| `alex.conversations` (`conversations`)                        | 3 → 4        | Ticks. `owner`: `create rename settle deleteSettled markRead retryWorker get`. `worker`: `report`. The worker `report` still takes the conversation ID and generation from `ctx.principal`.                                                                                                        |
| `alex.conversation-list` (`conversations`)                    | 1 → 2        | Owner-only. `state: { list: listOf(catalogSchema) }`, `methods: { loadOlder }`. See section 4.                                                                                                                                                                                                     |
| `alex.conversation-row` (`conversations`)                     | 1 → 2        | Owner-only.                                                                                                                                                                                                                                                                                        |
| `alex.developer` (`developer`)                                | 5 → 6        | Ticks. `owner`: `webBuild` (a builder over `followNative`). `worker`: `apply`.                                                                                                                                                                                                                     |
| `alex.devices` (`devices`)                                    | 1 → 2        | Owner-only.                                                                                                                                                                                                                                                                                        |
| `alex.conversation-files` (`files`, factory in `folder.ts`)   | 9 → 10       | Owner-only. Drop `variant: "owner" as const` in `folder.ts`.                                                                                                                                                                                                                                       |
| `alex.project-files` (`files`)                                | 8 → 9        | Owner-only.                                                                                                                                                                                                                                                                                        |
| `alex.mcp` (`mcp`)                                            | 2 → 3        | Ticks. Both variants had a `servers` member with **different schemas**, so the worker's must be renamed. Name it `leased: arr(InstanceSchema)`. `worker`: `leased lease call`. `owner`: `servers instances signIns upsert remove setEnabled importJson restart signIn paste cancelSignIn signOut`. |
| `alex.projects` (`projects`)                                  | 2 → 3        | Owner-only.                                                                                                                                                                                                                                                                                        |
| `alex.providers`, `alex.login` (`providers`)                  | 4 → 5, 1 → 2 | Owner-only.                                                                                                                                                                                                                                                                                        |
| `alex.conversation-resources`, `alex.resources` (`resources`) | 1 → 2 each   | Owner-only.                                                                                                                                                                                                                                                                                        |
| `alex.reviews` (`reviews`)                                    | 1 → 2        | Ticks. `owner`: `prepare start`. `worker`: `mine report`.                                                                                                                                                                                                                                          |
| `alex.conversation-review`, `alex.conversation-reviews`       | 1 → 2 each   | Owner-only.                                                                                                                                                                                                                                                                                        |
| `alex.search-feed` (`search`)                                 | 1 → 2        | Worker-only. No ticks; the factory refuses non-workers.                                                                                                                                                                                                                                            |
| `alex.search` (`search`)                                      | 2 → 3        | Owner-only.                                                                                                                                                                                                                                                                                        |
| `alex.settings` (`settings`)                                  | 4 → 5        | `values` has no tick: owners and workers both get it. Tick `owner` gives `set`. The factory refuses the `server` principal.                                                                                                                                                                        |
| `alex.conversation-status` (`status`)                         | 1 → 2        | Ticks. `owner`: `statuses`. `worker`: `report`.                                                                                                                                                                                                                                                    |
| `alex.voice` (`voice`)                                        | 1 → 2        | Owner-only, no members.                                                                                                                                                                                                                                                                            |
| `alex.worktrees` (`worktrees`)                                | 1 → 2        | Ticks. `owner`: `worktrees status remove`. `worker`: `admit endAdmission`. A method named `admit` doesn't clash with the serve option.                                                                                                                                                             |

Patterns to copy (all at `867444aa6`):

- `apps/p2/plugins/status/{contract,server}.ts`: the smallest mixed contract.
- `apps/p2/plugins/mcp/{contract,server}.ts`: worker and owner ticks over one
  supervisor.
- `apps/p2/plugins/sessions/server.ts`: `ungranted(...)` in a large factory.

**Callers** (the compiler finds them all; this is the inventory):

- **Workers holding server contracts** read `granted(ref, "report")` (or
  another member) where they read `inVariant(ref, "worker")`, and
  `expectGranted` where they used `expectVariant`. Files:
  - `chat/worker.ts:289`
  - `status/worker.ts:50,63`
  - `titles/worker.ts:21`
  - `search/worker.ts:197`
  - `mcp/worker.ts:35,60,93,134` (rename `servers` to `leased`)
  - `developer/worker.ts:36`
  - `reviews/worker.ts:19,96`
  - `worktrees/worker.ts:29,142`
- **`providers/worker.ts:27`**:
  `inVariant(settings, "worker")?.values.value ?? defaults`. It must still
  fall back to `defaults` while the reference is unbound, so use
  `live(settings)?.values.value ?? defaults`. A bare `.value` can throw
  `not_ready`.
- **Server facets holding owner-only refs**: drop the narrowing.
  - `artifacts/server.ts:41,47`
  - `conversations/server.ts:108`
  - `reviews/server.ts:64`

Keep their "Chat unavailable" errors only if a reference can still arrive
unbound there. Otherwise delete them.

## 4. The sidebar list is a followed member

In `conversations/contract.ts`, declare `ConversationListView` with
`list: listOf(catalogSchema)`. The value keeps its shape, `{ rows, moreAfter }`.
In `conversations/server.ts`, the factory keeps
`self.list("recent", [[data.rows.recent, { projects }]], { first: SIDEBAR_PAGE_SIZE })`
and returns `list: list.value` directly (the contract has no ticks).

What changes, and what to check:

- The list runs only while something follows it, and it isn't part of
  hydration. Reading `ref.list.value` without a watch throws `not_ready`.
  Both browser sidebars watch it (`useWatch` in
  `apps/web/src/features/conversations/use-conversation-list.ts`, and
  `createLive` in web2), so they keep working.
- Pausing the last follower drops the window, and following again opens a
  first page. `more` on a paused list answers `null`.
  - Confirm that on phone layouts (sidebar sheet closed and reopened) the hook
    that holds the view and the watch stay mounted together.
  - If closing the sheet now resets the sidebar to its first page, document it
    in `docs/architecture.md` (first paragraph). Don't work around it.
- Named-query arguments must be strict JSON. `{ projects }` comes from
  `JSON.parse` and is checked, so it qualifies. `search/server.ts` already
  omits `projects` instead of passing `undefined`. Keep it that way.

## 5. Other Chord API changes

- **Documents.** Rename `defineState` / `self.state` to `defineDocument` /
  `self.document`:
  - `chat/worker.ts`: `alex.draft`, `alex.comments`.
  - `mcp/server.ts`: `alex.mcp.leases`, `alex.mcp.memento`.

  Names, versions, `migrate`, and `checkpointWhen` stay as they are. Stored
  documents are unchanged.

- **`PluginsState.base` is now `readonly string[]`.** An empty array is
  truthy, and this doesn't fail typecheck. In `src/hosts/updates.ts:324`, read
  the base files with `await plugins.changedBase(context)`. It sweeps first,
  so a save whose watcher event hasn't arrived still counts. Use
  `base.length > 0` everywhere the flag was read (lines 330, 333, 377).
  - Optionally add the file list to the `restartRequested` result, so
    `apply_changes` can say why it restarted.
  - Update `test/updates/updates.test.ts:77` and `test/updates/tool.test.ts:84`
    to wait on `.base.length > 0`.
  - The existing "nothing changed: current" test is the regression guard for
    the truthy array. Don't weaken it.
- **`FollowAttachment.detach` is called without `this`.** Check every
  `self.follow` attachment:
  - `chat/worker.ts:115,178`
  - `status/worker.ts:30`
  - `status/server.ts:19`
  - `harness/core.ts:107`
  - `fs/missing-folders.ts:23`
  - `followNative` in `refs.ts`

  Arrows and Durable 1.8.0's own observations are fine.

- **Types that are gone.** Replace `Held<C>` with `Reference<C>`:
  - `apps/web/src/lib/chord.ts`
  - `apps/web/src/features/conversations/use-conversation.ts`
  - `apps/web/src/features/files/use-folder-files.tsx`
  - `apps/web2/src/lib/chord/primitives.ts`

  `hostErrorText` falls through for new `HostError` kinds (`follow_failed`,
  `link_closed`, `listener_error`, `query_failed`). Check that their text
  reads well in the logs.

## 6. Browser apps

**`apps/web` (React)**

- Replace `useVariant(ref, "owner")` with `useLive(ref)`:
  - `use-active-conversation.ts:38`
  - `review-bar.tsx:24`
  - `use-reviews.ts:12,21`
- Replace `ref.variant === "owner"` / `!== "owner"` checks:
  - **Owner-only contracts** (`Chat`, `ConversationListView`, `Search`,
    `Providers`, files): the check meant "bound yet". Use `live(ref)` from
    `@alex/app/v1`, or `useLive`. Affected files: `use-outbox.ts`,
    `use-server-draft.ts`, `use-conversation-list.ts:45`,
    `comments-context.tsx`, `use-providers.tsx`, `use-search.ts`.
  - **Mixed contracts** (`Conversations`, `ConversationStatus`, `Reviews`,
    `Worktrees`, `Developer`): use `granted(ref, ...X_OWNER)`. Affected
    files: `use-conversation-list.ts:74`, `use-reviews.ts:28`,
    `use-worktrees.ts`, `lib/page-update.ts`, and the three `commands.ts`
    files, whose
    `Extract<Reference<…>, { variant: "owner" }>` types become the exported
    view types.
- Update the `useVariant` mock in `use-active-conversation.test.tsx` to
  `useLive`. Change the mocked references to plain members (no `variant`).
- `reloadForMismatch()` matches `/handshake: protocol/`. The 1.8.0 message is
  unchanged. Widen it to `/^handshake:/` so a future codec-level refusal
  reloads too. Section 8 verifies how pages still on 1.6.1 behave.

**`apps/web2` (Solid)**

- Delete `owner()` from `src/data/chord.ts`. Then update its 22 call sites in
  `src/data/*.ts`:
  - Owner-only refs: use the reference directly.
  - Mixed refs (`conversations.ts`, `mcp.ts`, `reviews.ts`, `settings.ts`,
    `worktrees.ts`, `start.ts`): use `granted(ref, ...X_OWNER)`.
- `createLive` already treats a throwing `.value` as "no value". Update its
  comment ("A member its variant lacks").
- MCP settings: the owner's `servers` keeps its name; only the worker's member
  was renamed.

## 7. Durable, pi-env, pi-mcp, pi-ai, Codemode

- **Durable store migration (no Alex code change).** `StoreStorage.open(store, "alex.durable", ctx)`
  (`src/harness/core.ts:67`) now does two things on open:
  - moves the `tasks` and `submissions` tables to v2 (indexed strings become
    plain text);
  - rewrites old document addresses in `chord_documents`.

  This happens lazily, when each conversation's worker first opens. It only
  goes forward: 1.6.1 can't open a migrated store. The migration refuses
  stored NUL or lone surrogates.

  On 2026-12-03, a read-only scan of 148 of the
  owner's 150 worker stores found none in task kinds, submission request IDs,
  or `alex.durable` document kinds and keys. Two stores were open in WAL and
  couldn't be read. Request IDs seen: UUIDs, `review:<sha256>`, and
  `compaction:<n>`. Task kinds: `alex.title`, `pi.generation`, `pi.tool`,
  `pi.compaction`. Section 8 re-checks every store on a copy.

- **Request ID boundary (recommended, same commit).** Durable now refuses an
  empty, NUL, or lone-surrogate request ID inside the transaction. Validate at
  the contract boundary instead:
  - Add a printable-ASCII pattern (for example `^[!-~]{1,200}$`) to
    `requestId` in `chat/contract.ts` (2×), `conversations/contract.ts`, and
    `reviews/contract.ts`. The contract versions are rising anyway.
  - First, `git grep` every producer: browser UUIDs, `review:`,
    `compaction:`, and any other server-made IDs. Confirm that all of them
    match the pattern.
- **pi-env.** `FileSystem.flushDir` is new and required. Alex builds no
  `FileSystem` of its own: `LocalExecutionEnv` and `NodeExecutionEnv` come
  from Pi. Typecheck will confirm. The bundled daemon updates with the
  package. Alex doesn't use `JsonlStorage` over `RemoteExecutionEnv`.
- **pi-mcp.**
  - No required change. `McpClient` still sends `initialize` first and falls
    back to `server/discover`.
  - `validateMcpServerConfig` now accepts `protocol` and type
    `streamable-http`. In `mcp/config.ts`, `rowOf` drops `protocol` without
    saying so. That's acceptable, because negotiation falls back on its own.
    Add a skip reason only if the owner wants the key respected (section 11).
  - The Windows `cross-spawn` change doesn't affect Alex: it passes `command`
    and `args` separately.
- **pi-ai.**
  - The `openrouter-images` API identifier changed meaning. Confirm Alex has
    no reference to it: `git grep -n openrouter-` and check
    `providers/catalog.ts`.
  - `model-catalog.json` (v1) holds catalogs fetched for pi-ai 1.6.1. pi.dev
    picks the catalog from the User-Agent version, and the cache refreshes
    after 4 hours. Confirm that a cached 1.6.1 catalog loads under 1.8.0. If
    it doesn't, raise the cache's `FILE_VERSION` (derived data may reset).
  - Built-in catalogs retired some models. An owner's `enabled_models` row
    can still name a retired ID. Confirm that the model picker and
    `model_unavailable` handle it.
- **Images.** `createNodePhotonImages` (`coding-tools/worker.ts`) is
  unchanged. Switching to `createNodePiImages` is follow-up work.
- **Codemode.** Picks up the `tools` / `console` shadowing fix. No change
  needed.

## 8. Tests and verification

**Test changes (no weakening).**

- Replace `expectVariant(..., "owner"|"worker")` with the references used
  directly (owner-only contracts) or `expectGranted(...)` (mixed contracts).
  Delete `if (x.variant !== "owner") throw …` guards. Affected:
  - `test/support/{workers,files,mcp}.ts`
  - about 15 test files: `git grep -nE 'variant|expectVariant' apps/backend/test`
- Inline test contracts drop `variants` and raise their version:
  - `test/workers/processes.test.ts` (the `Probe` contract)
  - the contract at `processes.test.ts:19`
  - `test/resources/resources.test.ts`
- **Followed list in tests.** `chat.test.ts`, `conversations.test.ts`, and
  `pagination.test.ts` read `sidebar.list.value` without a watch. Make
  `workerFixture` follow its `sidebar.list` for the fixture's life: start a
  watch and stop it at close. In `pagination.test.ts`, follow each extra view
  (`scoped`, `otherTab`, `oldest`) before its assertions. Assertions and
  timeouts stay as they are.
- **One new regression test (security).** Variants used to separate what
  owners and workers can reach. Now admission does, and a wrong `grantBy`
  would expose owner methods to an agent's worker without any type error.
  Extend `test/workers/recovery.test.ts`, which already holds `Conversations`
  as a worker:
  - the worker reference has `report` and no `create`
    (`!ref.granted.has("owner")`);
  - the fixture's owner reference has `create` and no `report`.

  One test is enough. Don't add one per contract.

**Before every commit** (AGENTS.md): `npm run format`, `npm run format:check`,
`npm run typecheck`, `npm test`, `npm run build`, and `npm run web2:check`.
Use a clean `npm ci` in the worktree before the final run.

**Cross-version home (faux provider, required).** Same method as the 1.6.1
upgrade:

1. In a scratch copy of `main` (1.6.1), write a throwaway script around
   `test/support/workers.ts` that keeps its temporary home. Have it record:
   - a settled conversation with a title (`alex.title` task)
   - a second branch (`alex.branches`)
   - a saved draft and review comments (Chord documents)
   - an artifact
   - a review with a report (`review:` request ID)
   - a run held open by the faux gate (an interrupted `pi.generation`, and if
     possible a `pi.tool`)
   - a project, a setting, and an MCP server row
2. Open that home from the worktree (1.8.0), with the faux provider. Check:
   - history, branches, draft, comments, title, artifact, and review survive;
   - the interrupted run resumes exactly once;
   - resending an admitted `requestId` doesn't admit it twice. This is the
     check that matters most: submissions are re-encoded by the migration.

   Don't commit the scripts.

**Dry run against the owner's real data (required, read-only).**

1. Copy the home without stopping Alex. For each SQLite file, use
   `sqlite3 "$f" ".backup '$dst'"`:
   - `~/.alex/server/store.sqlite`
   - `~/.alex/workers/conversation/*/store.sqlite`
2. Don't copy `auth.json`. Don't start a server on the copy: it would resume
   runs against real providers, refresh OAuth tokens (which can rotate the
   owner's real tokens), and start MCP servers.
3. With the worktree's packages, run a throwaway headless script:
   - Open every copied worker store with Chord's `openStore`.
   - Run `StoreStorage.open(store, "alex.durable", ctx)`.
   - Read each conversation's entry heads and its submissions.
   - Report per store: migrated, or the error.

   Every store must migrate. If any store refuses, stop and ask the owner.
   Durable refuses rather than repairs, so it needs a decision.

4. Delete the copy afterwards.

**Manual UI smoke** (worktree build, faux home, separate `PORT` and `ALEX_HOME`):

- web and web2: the sidebar, Load older, project scope, search, a
  conversation, the composer draft across two tabs, the Files and Changes
  panels, reviews, worktrees, Settings (including MCP), and devices.
- A tab still running the **old** build, pointed at the new server, must
  reload itself once. This checks the handshake refusal from the old client's
  side.
  - If it doesn't, tell the owner in the deploy notes: pages and installed
    apps need one manual reload.
  - Also mention that a tab that already used its once-per-session reload
    flag (`alex-contract-reload` / `alex-web2-contract-reload` in
    `sessionStorage`) won't reload by itself.

## 9. Documentation (same commit)

- **`docs/storage.md`**:
  - `defineState` → `defineDocument` (line 14 and the sample at line 177).
    The "Persisted Chord state" rows keep their stored names.
  - The Durable row's package version becomes 1.8.0. Verify that `pi.tool`
    is still v4 and `pi.generation` v3 in the installed package.
  - Rule 7: say that 1.8.0's `StoreStorage` moves its tasks and submissions
    tables to v2 and rewrites document addresses as each worker opens, and
    that going back to 1.6.1 needs the home backup taken before the upgrade.
- **`docs/architecture.md`**:
  - Under "Plugins define features and contracts": contracts that owners and
    workers share grant members through `owner` and `worker` ticks, admitted
    by principal; owner-only contracts check the principal in the factory.
  - Sidebar behavior, if section 4 changed it.
- **`AGENTS.md`**:
  - The pi version lines (section 1).
  - The code rule on `requireOwner` / `ownerMethods`: add "serve a contract
    that workers and owners share with ticks and `grantBy`, and narrow
    references with `granted` / `expectGranted`".
- **Commit message**: "Upgrade Alex to Pi 1.8.0". Cover:
  - variants → ticks, with every remote contract version raised;
  - the followed sidebar list;
  - the `base` list fix;
  - how stored data migrates: Durable's forward-only `StoreStorage`
    migration on each worker's open; Chord stores and documents unchanged;
    no Alex schema version changes;
  - what the cross-version and real-home dry runs showed.

## 10. Deployment (owner, after the commit is on `main`)

The implementing agent can't deploy from inside Alex: stopping the server
ends its own conversation. Give the owner these steps:

1. Wait until no conversation is running a turn.
2. Stop Alex: `launchctl bootout "gui/$(id -u)/local.alex"`, or Ctrl+C on
   `npm start`.
3. Back up the stopped home:
   `cp -cR ~/.alex ~/.alex-before-pi-1.8.0` (an APFS clone, which is cheap).
4. In the checkout:
   `git checkout main && git merge --ff-only pi-1.8.0 && npm ci && npm run build`.
5. Start Alex again (`launchctl bootstrap …` or `npm start`). Restart the web2
   dev server too, if it runs.
6. Smoke test: open an old conversation (its store migrates now), send and
   continue, check the sidebar, and make a trivial plugin edit with
   `apply_changes`. The edit should reload plugins, not restart the server:
   this checks the `base.length` fix.
7. To roll back: stop Alex, check out the previous commit, run `npm ci` and
   `npm run build`, then move `~/.alex` aside and restore
   `~/.alex-before-pi-1.8.0`. Keep the upgraded home in case it holds new
   writes.

## 11. Follow-ups (not part of the upgrade commit)

1. **Images**: try `createNodePiImages` in `coding-tools/worker.ts` (18 MiB
   peak against Photon's 229 MiB in Pi's example). Keep Photon's fixes either
   way.
2. **MCP stateless servers**: open `client.listen(...)` in
   `mcp/instances.ts` for servers that negotiated `2026-07-28`, so their tool
   list stays live. Then decide whether the paste parser and the stored config
   should support `protocol` (a storage version bump on `alex.mcp-data`
   `config`).
3. **Files views as followed state (optional cleanup)**: `ConversationFiles`
   and `ProjectFiles` already do by hand what `whileFollowed` does. Their
   `watch` param, the `watch`/`unwatch` methods, and the counter in
   `watch-folder.ts` start git status and the file watcher only for watching
   holders. Making `repo`, `revision`, `changes`, `truncated`, and `staged`
   followed members whose provider starts the watcher on attach would remove
   all of that. One-off calls (`watch: false`) would then run no git status.
   Do it only when that code changes for another reason. Elsewhere it doesn't
   pay: the rest of the state is small, always watched, or read by plain
   server logic (`Projects.projects`, `Chat.branches`), which can't depend on
   followed members.
4. **Apply reporting**: return `changedBase` files in `apply_changes`'s
   answer, if that wasn't done in section 5.
