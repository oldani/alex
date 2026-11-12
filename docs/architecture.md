# Architecture

Alex is a local-first web UI for a coding agent, built on Chord v2 and pi packages
pinned at **1.5.2**. The server runs from TypeScript source on Node >=22.19.0; Vite
builds the React/Tailwind/shadcn web app.

Settings, projects, provider sign-in, resources, devices, and conversations use
Chord plugins. Each conversation runs in its own worker process and store. The
outbox, synced drafts, unread marks, and full-text search are implemented. The
legacy conversation service, socket, in-memory index, and protocol package are
gone. Hot reload and upcoming product work are in [roadmap](roadmap.md).

## Hosts and transport

```text
browser (client Chord host, no address)
  └─ cookie-authenticated WebSocket /chord
       └─ server host: Server(), principal { kind: "server" }
            ├─ Chord HTTP, files, owner access, web routes (base code)
            ├─ catalog/status, settings, projects, providers, resources, devices
            ├─ server/store.sqlite (Chord store; sidebar reads never fork)
            ├─ auth.json (pi-ai credentials, cross-process file lock)
            └─ IPC → Conversation({ id }) worker host (on first Chat hold)
                       ├─ chat, providers, resources, titles, coding-tools, codemode
                       └─ workers/conversation/<id>/store.sqlite + files/
```

- `createHttp`, `createPlugins`, and `createHost` are wired directly in
  `apps/backend/src/server.ts`; the application kit's `startServer` is not used.
- Each plugin owns its contract in `apps/backend/plugins/<feature>/contract.ts`
  and its default-exported server facet in `server.ts`. Plugins are not npm
  workspaces: Chord builds them with esbuild against shared host packages.
- Host-lifetime `local` objects with empty params own tables and natives. Owner
  `remote` views expose them. Data remains shared across devices, with live
  queries for tables and `self.follow` for native state.
- `@alex/app/v1` is the browser-safe plugin API; `/node` and `/server` are
  Node-only modules. `/worker` exposes harness and worker registries. `packages/app/v1` is a
  symlink to `apps/backend/src/app/v1`: Node export targets cannot leave a package
  with `../`, so the exports point through that symlink to the authoritative files.
- Server and conversation host kinds are defined in `src/hosts/identities.ts`.
  Owner principals carry a device session ID; worker principals carry a
  conversation ID and generation. Only owners and the server may route to workers.
- The web app holds contracts with Chord's React hooks, inside `HostProvider`.
  One reconnecting Chord link serves the migrated features. A protocol/contract
  mismatch reloads the page once, guarded in `sessionStorage` against a loop.
- Chord's plugin watcher only marks changes. There is no automatic reload or
  Apply changes action yet. Explicit server-then-workers rollout is tested. Base
  code changes reach workers on server restart: the worker base is built once,
  warmed after listen, and forked from `cache/workers/conversation`.

### Device identity and Chord 1.5.2

Owner remote views use `owner:<device>` principal keys, **not** a shared `owner`
key. In 1.5.2, `host.revoke` ends a shared object using
its creating principal, ending every holder of that object. Device-specific keys
are necessary to sign out one device without breaking another. Host-lifetime
local objects still share all persistent data. Other keys are `server` and
`worker:<conversation>`; owner revocations are `{ device }` and `{ owners: true }`.

`Devices` has no params: `current` is the caller's device from its principal.
`addLink({ origin })` takes the page's origin, used only to construct a link when no
public URL is configured (HTTPS, or HTTP on loopback); it is not an identity or an
admission rule. `GET /owner/session` only answers whether this device is still
signed in, for the reconnect loop.

## Data ownership

`ALEX_HOME` defaults to `~/.alex`. Directories are private (0700), databases and
secret files are 0600. A Chord process lock on the real home path refuses a second
server after a one-second wait. On platforms with filesystem socket locks, a stale
lock fails closed with the path to remove after confirming no server is running.

```text
<ALEX_HOME>/
  owner-key                 HMAC signing key; never sent to browsers
  owner-revoked.json        revoked session IDs and expiry bounds
  devices.json              labels, creation times, last-used times
  owner-token.txt           newest startup invitation (one use, 10 minutes)
  auth.json                 pi-ai provider credentials, under proper-lockfile
  server/
    store.sqlite            projects, settings, provider OAuth device ID
    search.sqlite           FTS5 message index (derived; dropped on a schema change)
    files/                  Chord Files
  workers/conversation/<id>/
    store.sqlite            Durable records (owner alex.durable), worker documents
    files/                  worker Chord Files
  scratch/<id>/             cwd without a project
  cache/workers/conversation/  worker base, rebuilt per server start
  cache/node/               Node compile cache
  logs/conversation-<id>.log  stdout/stderr, 1 MiB + one previous file
  AGENTS.md, skills/, prompts/
```

- No `alex.sqlite` or `durable.sqlite` is opened by the server. This is greenfield:
  there is no data migration. Old files are not imported or silently deleted.
- Settings are a validated key/value table. Projects are canonical folders with
  name, git metadata, timestamps, and trust flag. Missing folders are followed
  from filesystem checks; git and branch requests re-detect the repository.
- Providers own `Models`, the credential watcher, and in-memory login flows through
  a host-lifetime native. A login's prompt callback stays inside its owner. An
  answer closes that step before returning; stale or second answers are refused.
  Starting another login cancels the previous flow for that provider. Closing the
  dialog cancels the flow; shutdown drains it.
- `FileCredentials.modify` holds its cross-process lock across the entire callback,
  including OAuth refresh, and re-reads the file under the lock. Cancellation stops
  the caller waiting, but ownership is retained until the callback settles, and an
  aborted callback cannot write. Concurrent processes refresh a credential once.
- `auth.json` uses pi's credential shape. API keys are **literal strings**; `!command`
  and `$ENV` content is never executed or expanded. Provider environment-key support
  is still supplied by pi-ai. A directory watcher reloads external edits. Invalid
  edits keep the last good credentials, show a providers error, and refuse writes
  until fixed; invalid startup credentials fail closed. Secrets never cross a link.
- Owner files are atomically replaced using a private exclusive temporary file and
  rename. Device usage writes are throttled to once a minute per session and never delay
  authentication.
- Resource loaders live in the resources plugin; draft file search lives in the
  projects plugin and conversation-scoped search runs in the worker. Global/project
  precedence and filesystem caching are unchanged. Scratch conversations use global
  prompt resources only. The composer has no built-in commands: slash text other
  than templates and skills is sent as typed.
- Settings are read per key: an invalid stored value falls back to its default.
  Project adds check the canonical path inside the transaction, so concurrent adds
  of one folder add it once.

## Conversation workers and Durable

- The server's `alex.catalog:conversations` table owns the sidebar: UUIDv7 IDs,
  titles, project/cwd/scratch placement, model/thinking mirrors, settled state,
  activity times, unread marks (`lastAnswer` from the worker, `readThrough` from
  `markRead`, which never moves back), and the create's `requestId` (table v2). Its
  live query holds the newest 500 rows; `page` exposes older rows. The project
  filter is client-side; the search box asks the server (see Full-text search).
- Create takes a page-chosen UUIDv7 `id`. It commits a row, prepares its scratch
  folder if needed, then awaits `Chat.send`. The same `id` and `requestId` again
  answers the existing row (the send is idempotent by request ID); another
  `requestId` is `invalid`. A worker start waits up to 10 seconds for its row, so
  the page holds `Chat` beside the create. A failed first send removes that row,
  worker data, and scratch folder. Project folders are never deleted. Reconciliation removes worker
  directories without catalog rows; a row with no worker directory is normal.
- The worker's Durable conversation is always `ROOT_CONVERSATION_ID` (1). Entry
  and submission IDs remain Durable numbers, scoped to that worker. Alex metadata
  is the version-1 `alex.conversation` document, exposed separately as `Chat.meta`,
  never merged into `Chat.view.docs`.
- The host-lifetime `HarnessHost` opens `StoreStorage.open(store, "alex.durable",
  ctx)` beside Chord's own records. It creates the root only when absent.
  **Durable opens paused:** the worker connects to its parent before plugin load,
  waits for the harness to become live (a failed open fails startup), and calls
  `resume()` only after all facets load.
- `WorkerInit` is `{ home, conversation, generation, meta }`; `meta` is the
  catalog row's metadata (shared `metaFields` schema), written to the
  conversation document only when the store is new.
- `Extensions` supplies the live Durable registry; `HarnessConfig` supplies models
  and settings functions read at each use. Providers own file-locked credentials
  and Models in each worker, following read-only server settings. Resources own
  prompt sections, admission expansion, and first-load input gates. Coding tools
  include Photon images and preserve bash structured output in transcript details.
  Codemode owns a 256 MiB sandbox and drains in-flight scripts on reload. Removing
  the plugin cancels running scripts through Durable, except while the worker is
  stopping (`Liveness.stopping`), when the next worker replays them. The harness
  exposes its execution environments, so file search shares them.
- `Chat` exposes Durable's default 50–100-entry moving window, metadata, context
  token estimates/cost, entries paging, send/steer/follow-up, withdraw, stop,
  continue, and configure. Configure/rename/settle commit the document and await
  catalog reporting before returning. Status follows Durable's task graph: the
  worker pushes working/step only when they change, one push at a time, and
  reports the newest answer's entry ID to the catalog once per settled run.
  Workers report on themselves: conversation and generation come from the
  worker principal, never from the report body.
- `Chat.draft` is the persisted, version-1 `alex.draft` worker document
  (`{ text, updatedAt }`) on a host-lifetime local object; `saveDraft` writes it
  and a send clears it. `Chat.stop` withdraws queued inputs one by one before
  aborting and returns their texts for the composer.
- Workers stop after five idle minutes only when holds, calls, and Durable tasks
  are all idle. A running worker that crashes restarts for its holders up to five
  times in 60 seconds; the sixth crash and failed starts wait for explicit Retry.
  Reports are fenced by conversation and in-memory worker generation.
- Output goes through one append stream per conversation (no synchronous I/O on
  the server's event loop), private, rotated at 1 MiB with one previous log; failed status includes
  a short stderr tail with the home path redacted. Deletion removes the row before
  suspending/stopping its worker and deleting its store and scratch folder.
  Chord 1.5.2 suspends held routes on stop, so the page confirms with the
  catalog's `get` (any row, not just the live list's 500) when its hold fails or
  its row leaves the list: a missing row is "deleted", otherwise a failure offers
  Retry. A start for a missing row fails with `conversation_deleted`. Deletion
  also drops the worker component's crash, failure, and log state.
- Installed-API constraints: `retry` is reserved on references, so the catalog
  action is `retryWorker`. React's `useHold` has no disabled form;
  `useOptionalHold` in `lib/chord.ts` holds only with params, so the new-chat
  screen never starts a worker. Cross-plugin contracts import shared
  schemas from the versioned app API, not through another plugin's contract.

## Full-text search

- The `search` plugin's server object opens `server/search.sqlite` (0600) as a
  native, outside the Chord store: `messages` (unique by conversation and entry),
  an external-content FTS5 table kept by triggers, `cursors`, and an `epoch`. A
  schema version change drops and rebuilds it from the workers' catch-up.
- Each conversation worker's indexer (host lifetime) catches up at start and after
  every entry commit (Durable's `observeCommits`): it pages entries after the
  server's cursor (200 at a time) through `SearchFeed.index`. Each acknowledged
  page moves the cursor to its last entry (Durable commits on one line, so IDs
  never arrive out of order), and an interrupted catch-up resumes after the last
  committed page; inserts are idempotent. Clearing the index changes its epoch, and a batch from an
  older epoch is refused, so a catch-up in flight never skips entries.
- Indexed: the typed text of `alex.user`/`pi.user` entries and the text parts of
  assistant entries. Not tool results, thinking, or compaction summaries.
- `Search.search` (owner) never starts a worker. It reads the whole catalog (not
  only the live 500 rows) and takes the sidebar's project filter as `projects`,
  applied before any limit. Titles and project names match by substring in
  sidebar order; messages match through `ftsQuery` (words quoted and ANDed, the
  last one a prefix; never raw FTS syntax), restricted to the scoped conversations
  inside the SQL query, ranked by bm25, at most 40 plus `more`. Results carry each
  conversation's title and project, so the page renders them without its list.
  Snippets mark matches with `\u0002`/`\u0003`, rendered as text.
- Deleting a conversation forgets its rows. `Search.rebuild` is a persisted job
  (rerun after a restart) that clears the index and asks each conversation's
  worker in turn to scan (`IndexScan.scan`). It never stops a worker itself: while
  it runs, the workers component's idle timeout is two seconds
  (`whileBriefIdle`), so a worker it started stops through Chord's idle check once
  nothing holds it, and the rebuild waits for that (up to 10 s) before the next
  conversation. A worker in use is left alone.
- The page searches 150 ms after typing (`useMessageSearch`). Opening a hit sets
  page state (`alex.search.target`); the transcript loads 25 entries on each side
  of it (`loadAround`, merged into `ConversationTranscript` as a window without
  the live view's `before`, leaving gaps; a hit near the start has nothing
  earlier), re-applies the jump while the scroller settles (cancelled by reader
  input, a newer jump, or unmount), and highlights it for two seconds. Rendered items carry their `entryId` for this.

## Owner sign-in and security

Network reach is outside Alex: Tailscale Serve or any HTTPS reverse proxy can
forward to `127.0.0.1:3000`. A non-loopback `HOST` is refused. Never use Funnel or
expose Alex to people you would not trust with a shell on the host computer.

- Chord performs Host, Origin, Fetch Metadata, and WebSocket admission. Remote
  hosts must be explicitly allowed and use HTTPS. `ALEX_PUBLIC_URL` is an HTTPS
  origin and automatically adds its host to the allowlist. Other exact hosts,
  including ports where needed, are set through `ALEX_ALLOWED_HOSTS`.
- Anonymous clients have no Chord link or data contracts. Owner contracts refuse
  server and worker principals. Owner methods also check their caller.
- Startup prints `/owner#<token>` links; the fragment is cleared before the script
  POSTs the token to `/owner`. Tokens are hashed in memory, expire after ten minutes,
  work once, and have at most 32 pending entries. `/signin` also accepts a pasted
  token. Invitations do not survive a restart.
- Cookies are `alex_owner_<port>=<id>.<expires>.<signature>`, port-bound HMAC-SHA256,
  checked with `timingSafeEqual`; they are HttpOnly, SameSite=Lax, Path=/, 30 days,
  and Secure on remote requests. App-page loads renew cookies older than a day.
- `POST /signout` and the devices contract revoke a device and close its links.
  Sign out all rotates the signing key, clears devices/invitations, and revokes
  every owner link. Old cookies no longer authenticate.
- `npm run owner-link -- [origin]` reads the private owner key, answers a one-time
  loopback challenge, and mints only an invitation. The key itself never crosses
  HTTP. There is no challenge-based owner session or anonymous privileged route.
- Chord 1.5.2 has no configurable page-401 redirect handler. The app-page route is
  therefore a **public gate** that requires Chord’s admitted owner scope and a
  valid signed session, and only redirects
  anonymous users to `/signin`. Public install files contain no app data. All
  actual data contracts and other private routes still use deny-by-default auth.
- HTTP baseline headers include no-store, nosniff, no-referrer, framing denial,
  and nonce-based CSP. Alex adds styles, data/blob images, fonts, workers, and
  manifests. Inline theme/sign-in scripts carry each response's nonce. Assets
  use private immutable caching; manifests and worker entry points are revalidated.
- Static responses use `fileResponse` with a realpath-confined root and an explicit
  MIME table. Symlinks outside the web dist are refused; unknown files/routes are
  404. HTML is never cached by the service worker: both its owner gate and CSP
  nonce must come from the current server response.
- Vite proxies `/chord`, `/owner`, `/signin`, and `/signout`. It rewrites Host and
  supplies fixed forwarded headers; a narrow loopback relay admits only the
  `http://localhost:5173` development origin. No remote allowlist entry is needed
  for ordinary localhost development.

## Conventions and tests

- Validate at system boundaries with pi-schema and contract schemas; internal code
  trusts its types. Use `invalid("args", message)` for refused input, `forbidden`
  for authority, and `domainError(code, message, details?)` (a `PluginError` whose
  code is in `@alex/app/v1`'s `ErrorCode`) for safe domain errors.
- Owner views are `remote` contracts over a host-lifetime `local` object. A factory
  calls `requireOwner(principal)`; its methods come from `ownerMethods(data,
  [...names])`, which checks every caller. Worker variants expose only settings
  values and generation-checked catalog/status reports. A remote report validates
  the worker caller before forwarding to its server-local data object (local
  references act as their host, not the forwarding method's caller).
- Natives shared between objects or plugins go through keyed registries
  (`keyedRegistry`/`serveKeyed`), read at each use: `OwnerAccesses.owner`, the
  providers plugin's login flows.
- Methods that feel instant await their effects, so the page can guess:
  `useOptimisticCall` (`apps/web/src/lib/optimistic.ts`) shows a guess while the
  call runs; the answer follows its state, and a failure rolls back with an error.
  Guesses live where values render: conversation rows in the list hook (sidebar
  and header), model/thinking in the choice hook, projects, settings, devices.
  Work whose effect comes later shows a pending state, never a guessed outcome.
- Messages go through a per-conversation outbox (`features/composer/outbox.ts`):
  shown at once ("Sending…", "Queued"), sent in order with UUIDv7 request IDs while
  `Chat` is live, retried 0.5–10 s, and returned to the composer when refused
  (`invalid`, `forbidden`, `model_unavailable`, `conversation_deleted`) or after
  six failures. Stop takes unsent messages back. Sent messages are placed as
  `alex.user` entries carrying `{ requestId }`, so the page drops an outgoing
  message only when its own entry or queued submission shows (10 s fallback),
  never because other entries arrived. A new conversation opens `/c/<id>` at
  once; its create runs in a page-level queue (`conversation-start.ts`), so it
  completes even if the page navigates away, and a refused create restores the
  text on the new-chat page. Overlapping creates of one ID share one outcome.
- Drafts sync by revision (`updatedAt`): a newer server revision fills the
  composer unless it has unsaved edits. A send clears the server draft only when
  newly admitted and only while the draft still holds the sent text.
- Methods that feel instant await their effects. Long-running flows stay with
  their owner; native changes are followed, never copied into Chord by a listener.
  A root opened inside a method must use `withoutAbortSignal(ctx)`.
- Contracts are versioned without backward-compatibility adapters. Plugins import
  only their versioned app API, host packages, and permitted same-root modules;
  never import from the sibling pi checkout. Installed 1.5.2 signatures win over
  newer upstream examples. Adapted p2 code is attributed; see `third-party/pi.LICENSE`.
- Say conversation, not thread. Do not query Durable's private tables.
- Backend: `node:test` + tsx, temporary homes, fetch-only Chord HTTP, real socket
  admission/revocation checks, `testPlugin` with stubs, and client hosts on memory
  links. Cross-process credential tests use actual file locks and pi-ai's faux
  provider. Never call real model APIs in tests.
- Web: Vitest for selectors, contract-backed transcript paging/gaps, loading around a search hit, snippet marks, composer logic,
  the outbox and conversation starts, `useOptimisticCall` (happy-dom), QR countdown, and the reconnect loop's manual-clock backoff/wake/cancellation cases.
  Backend tests use real forks and faux models for chat, tools, project cwd safety,
  crash/resume, crash limits/Retry, busy/idle behavior, failed-create rollback,
  deletion, late join, explicit titles rollout, idempotent creates, send
  deduplication and drafts across a worker restart, unread marks, and search
  feeding (one conversation's word, a killed catch-up, delete, stopped workers,
  rebuild). No legacy skipped suite remains.
- Run `npm run format` after changes. Before every commit run `format:check`,
  `typecheck`, `test`, and `build` at the root.

## Verification

Headless Chromium verified the built page's owner redirect and sign-in, applied
styles, manifest and service-worker registration, device QR link generation,
second-browser sign-in, and immediate current-device sign-out with the other
browser still working. Mobile-sized layouts were inspected in Chromium.

Still unverified: physical-phone keyboard/safe-area/touch/installed behavior,
real Anthropic/OpenAI accounts (including OAuth pasted redirects), and an actual
HTTPS reverse proxy such as Tailscale Serve. Headless Chrome also verified a
message search with every worker stopped, opening an old hit (loaded around,
scrolled to, highlighted), the rebuild's progress, and a narrow sidebar. A
worker-backed transcript, reload/late join, no browser errors, and a narrow
viewport without horizontal overflow were verified in headless Chromium. A
Playwright end-to-end suite is not planned.
