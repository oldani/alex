# Phase 0: Foundations

Goal: a backend that opens both databases and the durable harness, serves an
HTTP + WebSocket API and the built web app on one port, and streams a
conversation view to a client as patches. A web API client and socket
client consume it. It runs on the user's PC and is reached from their phone
through Tailscale. No user features yet.

Depends on: nothing. Read `agent-harness.md` first.

## Scope

In:

- Dependencies, Node version, the `packages/protocol` workspace.
- `ALEX_HOME`, `alex.sqlite` with migrations, the settings and meta stores.
- The harness module: open, resume, close, failure handling.
- `alex.conversation` document and the in-memory conversation index.
- Host and Origin checks, HTTP error shape, WebSocket hub with
  subscriptions.
- Serving the built web app from the backend; the Tailscale setup.
- Web: API client, socket client, a view store that applies patches.
- One automated end-to-end test with the faux provider.

Out: providers, projects, conversation UI, any change to the prototype's
behavior. The prototype keeps running on its mock until Phases 1–3 replace it.

## References

- Durable README: Quick Start, Persist and Resume, Watching a Conversation,
  Storage, Errors, Your Own State.
- Durable examples: `13-chat.ts`, `20-late-join.ts`, `31-transcript.ts`.
- `durable/src/harness/view.ts` (`ConversationView`, `ConversationWindow`),
  `durable/src/harness/transcript.ts` (`ConversationTranscript`).
- `durable/docs/spec.md` §4.1 (`observeCommits`, `CommitPublication`).
- `chord/src/delta/README.md` (`applyImmutable`, op format).
- `chord/src/sqlite` (`openNodeSqliteDatabase`, `applySqliteMigrations`).

## Layout after this phase

```text
packages/protocol/            @alex/protocol, types only
  package.json                { "name": "@alex/protocol", "types": "src/index.ts" }
  src/index.ts                re-exports
  src/errors.ts               ApiError, error codes
  src/socket.ts               socket messages and topics
  src/conversations.ts        ConversationSummary, ConversationMeta
apps/backend/src/
  server.ts                   boot: config → createApp → listen → signals
  app.ts                      createApp(options): Promise<FastifyInstance>
  config.ts                   ALEX_HOME, HOST, PORT, ALEX_ALLOWED_HOSTS
  db/alex-db.ts               open alex.sqlite, run migrations
  db/migrations.ts            ordered migration list
  settings/settings.ts        typed settings registry + store + cache
  settings/meta.ts            internal key/value (device id, …)
  http/origin-guard.ts        Fastify hook: Host and Origin checks
  http/static.ts              serves apps/web/dist with an SPA fallback
  agent/harness.ts            open/close the Harness (only file creating it)
  agent/conversation-doc.ts   AlexConversationDoc (defineDoc)
  agent/index.ts              exported functions other modules call
  agent/conversation-index.ts in-memory index + observeCommits sync
  socket/hub.ts               WebSocket endpoint, subscriptions, backpressure
  routes/health.ts            GET /api/health
  testing/test-app.ts         temp ALEX_HOME, faux provider, teardown
apps/web/src/lib/
  api.ts                      fetch wrapper, ApiError parsing
  socket.ts                   one WebSocket, reconnect, subscriptions
  view-store.ts               applies value/ops to an immutable replica
```

## Decisions for this phase

- **Node `>=22.19.0`** (durable and pi-env require it). Update root
  `package.json` `engines` and the README.
- **Pin `@earendil-works/*` at exactly `1.5.0`** (no caret).
- **`@alex/protocol` is types-only.** Both apps import it with `import type`,
  so nothing from it exists at runtime and the backend build needs no extra
  step. Add `"packages/*"` to the root `workspaces`.
- **The conversation index is in memory, not a table.** It's rebuilt from
  durable at boot and kept current by `harness.observeCommits()`. Add a
  table later only if boot gets slow or search needs full-text indexing.
- **Scratch folders are named by a random UUID,** not the conversation id,
  because the folder must exist before the conversation is created (its cwd
  is set at creation). The path is the conversation's `cwd`, and
  `AlexConversationDoc.scratch` marks it.
- **No login.** Alex is for one person on their own tailnet. Tailscale
  decides which devices can reach the PC; Alex adds no accounts, tokens,
  or cookies.
- **Host and Origin checks stay.** They don't protect against other people;
  they protect against websites open in the user's own browser:
  - WebSockets ignore the same-origin policy, so any site could connect to
    `ws://127.0.0.1:3000/api/socket` and read conversations.
  - DNS rebinding lets a site point its own domain at `127.0.0.1` and then
    send requests the browser treats as same-origin, such as "run this
    command".

  The rules, using one list of allowed host names (`localhost`,
  `127.0.0.1`, `[::1]`, plus `ALEX_ALLOWED_HOSTS`, comma-separated, for
  example `my-pc.tail1234.ts.net`). Ports are ignored.
  1. Every request's `Host` host name must be in the list, else 403
     `forbidden_host`. This stops DNS rebinding.
  2. Every WebSocket upgrade and every request that isn't GET, HEAD, or
     OPTIONS must send an `Origin` whose host name is in the list, else 403
     `forbidden_origin`. A missing `Origin` is rejected too (browsers always
     send one on these requests; `curl` users pass `-H "Origin: …"`).

  These checks don't stop other programs on the PC, or another local web
  app on a different port, from calling the API. That's accepted for a
  personal tool.

- **Bind to `127.0.0.1` and publish with `tailscale serve`,** never on
  `0.0.0.0`. The phone uses `https://<pc>.<tailnet>.ts.net`, which gives a
  real certificate. HTTPS is required for the PWA install, the service
  worker, and the clipboard API, so a plain `http://100.x.y.z` address isn't
  supported. Don't use Tailscale Funnel (it makes the URL public).
- **One origin in production.** The backend serves `apps/web/dist` and the
  API on the same port, so the phone needs one URL. Vite's dev server and
  its `/api` proxy stay for development.
- **Error shape:** every non-2xx response is
  `{ "error": { "code": string, "message": string } }`. Codes are a string
  union in `@alex/protocol`. Phase 0 codes: `forbidden_host`,
  `forbidden_origin`, `bad_request`, `not_found`, `internal`.

## Wire protocol (put in `packages/protocol/src/socket.ts`)

```ts
import type { Op } from "@earendil-works/chord/delta"; // type-only

export type Topic =
  | { kind: "conversation"; conversationId: string; from?: string } // from: EntryId
  | { kind: "conversations" }; // the sidebar list; later phases add kinds

export type ClientMessage =
  | { t: "sub"; id: string; topic: Topic }
  | { t: "unsub"; id: string }
  | { t: "ping" };

export type ServerMessage =
  | { t: "value"; id: string; value: unknown } // full value; replaces the replica
  | { t: "ops"; id: string; ops: Op[] } // apply to the replica in order
  | {
      t: "end";
      id: string;
      reason: "stopped" | "ended" | "slow" | "failed";
      message?: string;
    }
  | { t: "error"; id: string; error: ApiError }
  | { t: "pong" };
```

Rules:

- `id` is chosen by the client and unique per socket.
- A `value` always comes first, then zero or more `ops` batches. A `value`
  can come again at any time (for example the folded `[["r", view]]` case
  becomes a `value`), and the client replaces its replica.
- The `conversation` topic sends `ConversationView` (durable) as the value.
  The `conversations` topic sends `ConversationSummary[]` as values only (no
  ops), at most every 250 ms.
- **Backpressure:** if `socket.bufferedAmount` exceeds 1 MiB, the hub stops
  that subscription's watch and sends `end` with reason `slow`. The client
  resubscribes; for conversations it passes `from` (see
  `ConversationTranscript.resume`).
- The client sends `ping` every 25 s; the server closes sockets silent for
  60 s.
- On socket close, every watch for that socket is stopped.

## Tasks

### 0.1 Dependencies and workspace

- Root: `engines.node >=22.19.0`, add `"packages/*"` to `workspaces`.
- Create `packages/protocol` (package.json with `"private": true`, `"type":
"module"`, `"types": "./src/index.ts"`, `"exports": { ".": { "types":
"./src/index.ts" } }`, a `typecheck` script, and `tsconfig.json`
  extending the base).
- Backend deps: `@earendil-works/pi-durable`, `pi-ai`, `pi-env`, `chord`,
  `pi-schema` at `1.5.0`; `@fastify/websocket`, `@fastify/static`;
  dev: `@alex/protocol`.
- Web deps: `@earendil-works/chord` `1.5.0` (for `chord/delta`); dev:
  `@alex/protocol`, `vitest`. Add `"test": "vitest run"` to the web
  package.

Check: `npm ci && npm run typecheck && npm run build` pass.

### 0.2 Config and `ALEX_HOME`

`config.ts` reads and validates (fail fast with a clear message):

- `ALEX_HOME`, default `~/.alex`. Create it with mode `0700` if missing;
  warn if an existing directory is group- or world-readable.
- `HOST` (default `127.0.0.1`), `PORT` (default `3000`).
  Warn at startup when `HOST` isn't a loopback address ("Alex is reachable
  from your network without a login; prefer `tailscale serve`").
- `ALEX_ALLOWED_HOSTS` (optional, comma-separated host names; validated as
  host names, no schemes or ports).
- `ALEX_WEB_DIST` (optional, default `apps/web/dist` resolved from the
  backend package): where the built web app is.

`createApp({ home, host, port, allowedHosts, webDist?, models? })` takes a
config object, so tests pass their own. `server.ts` is the only place that
reads `process.env`.

Update `apps/backend/.env.example`.

### 0.3 `alex.sqlite` and migrations

- `db/alex-db.ts`: `openNodeSqliteDatabase(join(home, "alex.sqlite"))` from
  `@earendil-works/chord/sqlite/node`, `chmod 0600` after creation, then
  `applySqliteMigrations(db, migrations, { table: "migrations" })`.
- Migration 1:

  ```sql
  CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated_at INTEGER NOT NULL);
  ```

  Later phases append migrations; never edit a shipped one.

- `settings/meta.ts`: `getMeta(key)`, `setMeta(key, value)`. Internal only;
  never exposed over HTTP.
- `settings/settings.ts`: a typed registry
  `defineSetting(key, schema, default)`, a cache loaded at boot,
  `get(key)` (sync, from cache), `set(key, value)` (validate with the
  schema, write the row, update the cache, notify listeners). No settings are
  defined yet; Phase 1 adds the first ones. Unknown keys in the table are
  ignored and logged once.

Check: unit tests for migrations on a fresh and on an existing database,
and for settings validation and cache updates.

### 0.4 Harness module

`agent/harness.ts`:

- `openAgent({ home, models, registry, settings, onReport })` opens
  `openNodeSqliteStorage(join(home, "durable.sqlite"))` (`chmod 0600` after
  creation), then `Harness.open(storage, { models, registry, settings,
env, onReport, conversationCreated, identity }, context)` with:
  - `identity: { attribution: { name: "alex", url: "<repo url>" } }`.
  - `env: ({ cwd }) => new NodeExecutionEnv({ cwd: cwd ?? home })` for now
    (Phase 2 switches to `LocalExecutionEnv`).
  - `registry`: `createRegistry()` with nothing installed yet (Phase 3
    installs tools).
  - `settings`: an object with getters over the settings cache (empty for
    now).
- After open: build the conversation index (0.5), then `harness.resume()`.
- `harness.closed.then(end => …)`: on `failed`, log it, end all socket
  subscriptions with reason `failed`, and reopen once after 1 s. If the
  reopen fails, keep the HTTP server up and answer conversation routes with
  `internal` "Agent storage failed: …".
- `closeAgent()`: stop the index observer, `harness.close(context)`. Called
  from Fastify's `onClose`.
- Use `BACKGROUND_CONTEXT` from `@earendil-works/chord/context` for
  long-lived work; per-request work uses a context cancelled when the
  request closes: `withAbortSignal(request.signal, BACKGROUND_CONTEXT)`
  (signal first) from `@earendil-works/chord/context`.

`agent/conversation-doc.ts`:

```ts
export type AlexConversation = {
  title: string;
  projectId: string | null; // null: scratch
  scratch: boolean; // cwd is a scratch folder Alex owns
  settled: boolean;
  deletedAt: number | null;
  createdAt: number;
};
export const AlexConversationDoc = defineDoc<AlexConversation>({
  kind: "alex.conversation",
  version: 1,
  scope: "conversation",
  history: "latest",
  fork: "current", // allowed for latest docs: "current" | "initial"; Phase 5 overwrites on fork
  initial: () => ({
    title: "",
    projectId: null,
    scratch: false,
    settled: false,
    deletedAt: null,
    createdAt: 0,
  }),
  checkpointWhen: () => true, // small doc: store every change as a full base
});
```

`agent/index.ts` exports only plain functions and Alex types, for example
`createConversation`, `getConversation`, `watchConversation`,
`listConversations`. Phase 0 implements `createConversation({ cwd, meta })`
(ownerless, writes the doc in `init`) and `watchConversation(id, window,
context)`, enough for the end-to-end test. Phase 3 adds the rest.

### 0.5 Conversation index

`agent/conversation-index.ts` keeps `Map<ConversationId, ConversationSummary>`:

```ts
// packages/protocol/src/conversations.ts
export type ConversationStatus = "working" | "waiting" | "settled";
export type ConversationSummary = {
  id: string;
  title: string;
  projectId: string | null;
  status: ConversationStatus;
  createdAt: number;
  updatedAt: number;
};
```

- **Boot:** `Harness` has no public conversation scan, but a commit's `tx`
  does: page with `harness.commit((tx) => tx.scanConversations({}, 200,
cursor), context)` (a read-only commit writes nothing). For each
  conversation, `harness.snapshot(AlexConversationDoc, id, context)` and
  `harness.snapshot(LiveDoc, id, context)`. Skip conversations without the Alex doc
  (task-owned children) or with `deletedAt` set.
- **Live:** `harness.observeCommits({ advance, end })`. `advance` must be
  synchronous, quick, and must not call the harness. It only reads
  `publication.changes`:
  - `document` change with `record.kind === "alex.conversation"`: upsert
    from `value` (or remove when `deletedAt` is set).
  - `document` change with `record.kind === "pi.live"`: `working =
value.run !== undefined`; update status if it changed.
  - `entry` write: set `updatedAt = Date.now()` for its conversation.
  - Then schedule a notification (coalesced, 250 ms) to `conversations`
    topic subscribers.
- `status`: `working` if `pi.live.run` is present, else `settled` if
  `settled`, else `waiting`.
- **Gap to know about:** `observeCommits` sees stored commits; streamed
  partials are deferred commits and arrive late. That's fine because the index
  only uses run presence, which changes in immediate commits. Confirm in a
  test that a run's start and end flip the status.

### 0.6 HTTP basics and origin guard

- `http/origin-guard.ts` registers an `onRequest` hook for every route
  (API, socket, and static files) implementing the two rules in Decisions.
  Parse `Host` and `Origin` with `new URL()`; anything unparsable is
  rejected. Compare host names lowercased.
- `GET /api/health` → `{ ok: true, version }`.
- Log rejected requests once per host name per minute (a phone on a new
  tailnet name shows up clearly in the logs).
- A Fastify error handler maps thrown errors to the error shape. Unknown
  errors log the stack and return `internal` with a generic message.
- Body schemas on every route (Fastify's JSON Schema validation, built with
  pi-schema).

### 0.6b Serving the web app and Tailscale

- `http/static.ts`: when `webDist` exists, serve it with `@fastify/static`;
  any GET that isn't `/api/*` and doesn't match a file returns
  `index.html` (client routing). Hashed assets get
  `Cache-Control: public, max-age=31536000, immutable`; `index.html`,
  `sw.js`, and the manifest get `no-cache`. When `webDist` is missing, log
  "Web app not built; run npm run build" and serve only the API.
- PWA: in `vite.config.ts`, set Workbox's `navigateFallbackDenylist:
[/^\/api\//]` so the service worker never answers API or socket
  requests.
- Root scripts: `npm start` builds nothing; it runs the built backend,
  which serves the built web app. Document `npm run build && npm start`.
- Tailscale (document in the root README, don't automate):

  ```sh
  npm run build && npm start               # backend on 127.0.0.1:3000
  tailscale serve --bg 3000                 # https://<pc>.<tailnet>.ts.net → 127.0.0.1:3000
  ALEX_ALLOWED_HOSTS=<pc>.<tailnet>.ts.net  # in apps/backend/.env
  ```

  Check the exact `tailscale serve` syntax for the installed version.

- **Verify on a real setup and note the result:** which `Host` header
  `tailscale serve` forwards (the `ts.net` name or `127.0.0.1:3000`), that
  `Origin` on requests from the phone is `https://<pc>.<tailnet>.ts.net`,
  and that the WebSocket upgrade works through it. Adjust the guard if
  the forwarded `Host` differs; never drop the Origin rule.
- Dev mode from the phone (optional): `tailscale serve` can point at Vite
  (5173) instead; add the `ts.net` name to Vite's `server.allowedHosts`
  and to `ALEX_ALLOWED_HOSTS`. Note it in `apps/web/README.md`.

### 0.7 WebSocket hub

`socket/hub.ts` with `@fastify/websocket` at `GET /api/socket`:

- Parse each client message against a schema; on invalid input send
  `error` and keep the socket open.
- `sub` with a `conversation` topic: `watchConversation(id, { from, min:
50 })`, send `value` with `watch.value`, then `watch.start(call => …)`
  sending `ops` for each `value` call. If the watch's ops are the root
  replacement `[["r", v]]`, send `value` instead. When the watch ends, send
  `end` with the matching reason.
- `sub` with `conversations`: send the current index as `value`, then on
  every coalesced change.
- Backpressure and heartbeat as in the protocol section.
- Unknown conversation → `error` with `not_found`.

### 0.8 Web clients

- `lib/api.ts`: `api<T>(method, path, body?)` using `fetch` with
  `credentials: "same-origin"`; parses the error shape into an `ApiError`
  class; throws on network errors with a readable message.
- The socket URL is derived from `location` (`wss:` on HTTPS pages,
  `ws:` otherwise, same host), so it works on localhost and through
  Tailscale without configuration.
- When the backend is unreachable (PC asleep, Tailscale off), show a
  non-blocking "Can't reach Alex on your computer" banner with the
  reconnect countdown, instead of failing silently.
- `lib/socket.ts`: one shared socket, lazily opened; `subscribe(topic,
handlers): () => void`; reconnect with backoff (0.5 s → 10 s) and
  resubscribe every active topic (conversations pass `from` from their
  transcript); ping every 25 s.
- `lib/view-store.ts`: `createViewStore<T>()` with `apply(message)` (a
  `value` replaces the replica; `ops` uses `applyImmutable` from
  `@earendil-works/chord/delta`), `getSnapshot()`, and `subscribe()` for
  `useSyncExternalStore`. Never mutate the replica.

Check: Vitest tests for the view store: value then ops equals the expected
JSON; a value mid-stream replaces the replica; invalid ops throw and the
store asks for a resubscribe.

### 0.9 Bundle check for `ConversationTranscript`

Phase 3 needs durable's `ConversationTranscript` in the browser. Importing it
from the `@earendil-works/pi-durable` root may pull pi-ai and provider code
into the bundle. Try it in a throwaway branch: import it in the web app, run
`vite build`, and compare bundle size.

- If the size delta is small (< 50 kB gzip) and the build works, keep the
  import and note it here.
- Otherwise, plan a small port in Phase 3 (`transcript.ts` only imports
  `idFromNumber` and types; credit the MIT license) and note it here.

### 0.10 End-to-end test

`testing/test-app.ts` builds an app on a temp `ALEX_HOME` with a `Models`
holding the faux provider (`fauxProvider()` from
`@earendil-works/pi-ai/providers/faux`, model `faux/faux-1`).

Test (`agent.e2e.test.ts`):

1. Create a conversation through `createConversation` with the faux model.
2. Open a WebSocket with `app.injectWS`, subscribe to it and to
   `conversations`.
3. Submit "hello" (direct `agent/` call for now); faux answers "world".
4. Apply every message to a replica with `applyImmutable`; wait until the
   replica holds a `pi.assistant` entry.
5. Assert the replica deep-equals a fresh `watchConversation` value's
   entries and `docs`.
6. Assert the `conversations` topic showed `working` then `waiting`.
7. Close the app; reopen it on the same home; the index has the
   conversation with the same title; a new subscription's first value has
   both entries.

Also test the origin guard: a request with `Host: evil.example` → 403
`forbidden_host`; a POST and a WebSocket upgrade with `Origin:
https://evil.example` or no Origin → 403 `forbidden_origin`; the same with
an allowed `ts.net` host from `allowedHosts` → allowed. Also: invalid socket
message → `error`; with a fake `webDist`, `/c/123` returns `index.html` and
`/api/nope` returns the JSON 404.

## Definition of done

- `npm ci`, `npm run typecheck`, `npm test`, `npm run build` pass.
- `npm run dev` starts both apps, and `/api/health` works from the
  browser through Vite's proxy.
- `npm run build && npm start` serves the app and API on
  `http://127.0.0.1:3000`; through `tailscale serve`, the phone loads it
  over HTTPS, the socket connects, and the PWA installs. Results of the
  Host/Origin verification are in Notes.
- The prototype UI still works on its mock (nothing user-visible changed).
- README updated for the Node version, `ALEX_HOME`, `ALEX_ALLOWED_HOSTS`,
  production start, and the Tailscale setup.
- Notes section below filled in with API differences found and the result
  of 0.9.

## Notes

### Implementation and API findings

- Implemented the Phase 0 foundations. The workspace UI still uses its mock;
  the connection banner is dormant until a live socket subscription is made.
  No providers, tools, or conversation command HTTP routes were added.
- All `@earendil-works/*` direct dependencies are pinned to 1.5.0.
  Web additionally uses pi-schema for validating socket/error envelopes, and
  pi-durable for the verified browser transcript export.
- Installed durable 1.5.0 IDs are branded **numbers**, not strings. The agent
  boundary validates decimal string IDs before converting them to numeric
  brands (no public ID decoder is exported). Summaries/topic IDs remain strings;
  native IDs inside a ConversationView remain numeric. The socket converts
  `ConversationTranscript.resume.from` to a string at the wire boundary.
- `defineDoc()` tokens have no public `kind` field; the observer compares the
  literal `"alex.conversation"`. Publication document values are native JSON
  objects; Alex metadata is narrowed inside the agent module. Change order is
  unspecified, so index document updates precede entry timestamps.
- Settings use typed definition tokens (`get(setting)` / `set(setting, value)`)
  rather than untyped string keys; SQL keys remain the declared setting names.
- `resume()` is synchronous. Watches require async listeners; `watch.closed`
  returns `aborted`/`listener_error` as well as the protocol reasons, mapped to
  stopped/failed respectively. Custom Alex metadata is read via snapshot;
  ConversationView includes the built-in documents.
- No repository URL exists yet (confirmed with the user). pi-ai attribution
  requires both name and URL, so attribution is explicitly disabled rather
  than sending a made-up URL or inheriting pi attribution.
- `@fastify/static` 10 uses FastifyReply in `setHeaders`, hence `reply.header()`.
  Fastify 5.12 provides `request.signal`; no conversation HTTP commands exist
  yet. Socket watches instead use a subscription AbortController, cancelled
  on unsubscribe/close, because their lifetime exceeds the upgrade request.
- The app creates no default Alex metadata for task-owned children. Ownerless
  Alex conversations write their metadata atomically in `init`.
- Harness failures stop subscriptions, then attempt one reopen after 1 second.
  A failed reopen preserves health/static HTTP service and returns a readable
  internal error from agent operations. Recovery and no-infinite-retry paths
  are automated tests.

### Review follow-ups

Changes made after a code review, with where they depart from the plan above:

- **`updatedAt` survives restarts.** At boot the index reads each
  conversation's newest entries (inside the same read-only scan commit) and
  uses the latest pi-ai message `timestamp`; it falls back to `createdAt`.
  Live entries use their own message timestamp, else `Date.now()`. No new
  storage: Phase 3 may move this to an `alex.conversation` field written by
  its `afterRun` hook during the v2 doc migration.
- **Reopen after failure** stays "once after 1 s" per failure, but a failure
  more than 60 s after the previous one is retried again, so a recovered
  harness that fails days later isn't down until restart. A failure within
  the window still is not retried (no loops).
- **Agent errors are transport-free** (`agent/errors.ts`, `AgentError`
  kinds `invalid_id`, `not_found`, `unavailable`). `http/errors.ts`
  `toApiError()` is the one mapping to the wire shape for HTTP and socket;
  Phase 3 adds durable errors (`ConversationBusy`, …) there. Fastify's own
  4xx errors keep their status and map 404 to `not_found`.
- **Static files:** only files under `assets/` (Vite's hashed output) are
  `immutable`; everything else is `no-cache`. A GET whose path has a file
  extension and matches no file is a JSON 404 instead of `index.html`, so a
  stale asset after a deploy never comes back as HTML. This narrows "any GET
  that isn't `/api/*` returns `index.html`" to extensionless paths.
- **Settings:** an invalid stored value logs a warning and uses the default
  instead of stopping startup (consistent with unknown keys).
- **Protocol drift:** runtime schemas stay in each app (protocol remains
  types-only) and are checked against the protocol types at compile time
  with `Equals` from `@alex/protocol`.
- **Web socket recovery has one owner:** when a consumer rejects a patch, the
  socket client resubscribes under a fresh subscription ID, so the old
  subscription's `end` can't reach the new one. `createViewStore` only
  clears its replica and rethrows.
- **Biome lint** (recommended rules) is on. Vendored shadcn `components/ui/`
  and `index.html` are excluded from Biome and restored to their
  pre-formatting state.

### 0.9 Browser bundle probe

Used throwaway branch/worktree `phase0-transcript-probe`, retaining the class
through a global reference so it could not be tree-shaken. Vite production build
passed: baseline main JS **645.96 kB / 207.32 kB gzip**; with
`ConversationTranscript` imported from the durable root,
**649.38 kB / 208.74 kB gzip**: **+1.42 kB gzip**, below the 50 kB threshold.
Keep the package implementation, exported by
`apps/web/src/lib/conversation-transcript.ts`; no Phase 3 port is needed.
The temporary global reference is not part of the app.

### Checks and manual handoff

- Automated: SQLite migrations/reopen, settings validation/cache/notifications,
  config/permissions, Host/Origin HTTP and upgrade checks, static/SPA/cache
  behavior, invalid socket messages, duplicate IDs, unsubscribe, slow consumers,
  heartbeat expiry, harness failure/recovery, and the faux-provider streaming
  and restart E2E. Web tests cover immutable replicas, API errors, lazy sockets,
  reconnect backoff/cancellation, transcript resume, and heartbeat.
- Final `npm ci`, `npm run typecheck`, `npm test` (9 backend + 11 web),
  and `npm run build` passed. Backend type-checking includes test files; the
  production build excludes test helpers.
- Desktop Chromium smoke checks passed: Vite-proxied `/api/health`, built app
  served by `npm start` (isolated home on port 3100 because the existing dev
  servers own 3000/5173), a completed mock reply, same-origin socket subscription,
  and JSON API 404. No browser page errors. Existing dev processes were left
  running; the isolated production process was stopped and its home removed.
- npm reports 10 low/moderate audit findings in shadcn/PWA build-tool dependency
  chains (none high/critical). No unrelated dependency upgrades were attempted.
  Vite also retains its existing large-main-chunk warning.
- `tailscale serve --bg 3000` syntax confirmed using installed Tailscale
  **1.102.4** (`tailscale serve --help`); no tailnet publishing configuration
  was changed.
- **Pending user verification (agreed before implementation):** Serve's forwarded
  Host, phone Origin (`https://<pc>.<tailnet>.ts.net`), WebSocket upgrade through
  Serve, and real-phone PWA installation. Add the tailnet name to
  `ALEX_ALLOWED_HOSTS`. Both possible forwarded Host forms (tailnet name or
  loopback) are accepted; the Origin allowlist remains mandatory.
- Full phase definition of done remains pending those real-phone checks.
