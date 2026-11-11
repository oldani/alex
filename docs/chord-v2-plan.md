# Chord v2 plan

Alex moves onto Chord v2 (`@earendil-works/chord` 1.5.2) and takes the patterns that
work in p2 (`pi/apps/p2`), a pi durable UI built on it. Alex is greenfield: no data
migration, and `ALEX_HOME`'s layout may change freely. Work happens on `main`, in
increments that each pass `format:check`, `typecheck`, `test`, and `build`.

## Decisions

| Topic              | Decision                                                                                                                                                           |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| HTTP               | Chord `http` (`createHttp`). Fastify is removed.                                                                                                                   |
| Structure          | Chord plugins, wired as p2 wires them (not the app kit's `startServer`).                                                                                           |
| Workers            | One worker process per conversation, each with its own store and Durable harness.                                                                                  |
| Hot reload         | Code is reload-safe from the start. A manual "Apply changes" comes after the core works.                                                                           |
| Sign-in            | Alex's own, owner only, copied from p2: owner key, one-time owner links, a signed cookie per device. Reaching the server (Tailscale, a tunnel) is outside the app. |
| Identities         | `owner` (per device), `server`, `worker`. A request without a valid owner session is anonymous and gets only the sign-in page.                                     |
| Names              | Internal API `@alex/app/v1`. Contracts live in each plugin's `contract.ts`.                                                                                        |
| Credentials        | p2's approach: `<ALEX_HOME>/auth.json` (0600) under a file lock. Every process reads it; any one refreshes, once.                                                  |
| Fork               | A fork is a new conversation and worker. Its history is copied into the new store.                                                                                 |
| Contract versions  | No backward compatibility. A page reloads when the server's contracts change.                                                                                      |
| Worker limits      | p2's: idle stop after 5 minutes, at most 5 crash restarts a minute, then wait for Retry.                                                                           |
| Search             | Full text, an FTS5 index on the server fed by workers.                                                                                                             |
| UI                 | Ours stays (Vite, React, Tailwind, shadcn). Chord supplies only data hooks (`chord/react`).                                                                        |
| Browser end-to-end | A few, each covering a path no other test covers (see [Testing](#testing)).                                                                                        |

## Why plugins without the app kit

Chord's worker component (`createWorkers`) and the app kit (`startServer`) are built
around plugins: the server builds each plugin's worker code with esbuild and ships it
to every worker. Going without plugins would mean rewriting idle stop, crash limits,
retries, the one-worker-per-address lock, and worker bundling.

The app kit's `startWorker` opens each worker's store itself and doesn't hand it to app
code. Durable needs that store (`StoreStorage`) to keep the transcript beside Alex's
data in one commit. p2 wires the parts directly for the same reason, and so do we:
`createPlugins`, `createWorkers` and `workerMain`, `createHttp`, and `filesFacet`.

Plugins are a folder layout, not extra runtime:

```text
apps/backend/plugins/chat/
  package.json     { "name": "@alex/chat" }
  contract.ts      contracts, also imported by the web app
  server.ts        server facet
  worker.ts        worker facet (one per conversation process)
```

Plugins import only `@alex/app/v1` (Chord re-exported, plus shared helpers), their
own files, and other plugins' `contract.ts`. They have no web facets: the UI is the
Vite app, which connects as a Chord client.

## Architecture

```text
phone / PC browser ── HTTPS proxy or localhost ──▶ server (127.0.0.1:3000)
                                                     ├─ Chord http: /chord link, Vite dist, file downloads
                                                     ├─ server host + <ALEX_HOME>/server/store.sqlite
                                                     │    catalog, projects, settings (search index and auth.json beside it)
                                                     └─ workers ── IPC ──▶ conversation worker (one per conversation)
                                                                            ├─ host + workers/conversation/<id>/store.sqlite
                                                                            │    Durable (StoreStorage) + Files
                                                                            └─ codemode sandbox (native)
```

- **Host kinds:** `Server` and `Conversation({ id })`. Contracts name their host with
  `hostAddress`, so the browser holds `Chat { conversation }` and the server relays
  the call to that conversation's worker.
- **Identities:** `{ kind: "owner", device }` for a request with a valid owner session
  cookie (see [Sign-in](#sign-in)), `{ kind: "worker", conversation }` for a worker,
  and `{ kind: "server" }` for the server's own code. Chord's HTTP layer checks
  `Host`, `Origin`, and Fetch Metadata, which replaces `origin-guard.ts`.
- **Catalog:** one server table row per conversation: title, project, cwd, scratch,
  model, settled, working, unread, timestamps. Workers push changes to it inside the
  method that made them, so the sidebar and search never start a worker. The sidebar
  is a live query (`self.query`).
- **Delete** removes the conversation's catalog row and its worker directory. Durable
  never has to delete anything.

### Base code and plugins

| Base code (`apps/backend/src`)                                                    | Plugins (`apps/backend/plugins`)                               |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Server start, worker entry, `createHttp`, `createWorkers`, `createPlugins`        | `conversations`: create, list, rename, settle, delete          |
| Sign-in: owner key, links, sessions, authenticator                                | `chat`: view, entries, send, steer, follow-up, stop, configure |
| The Durable harness object in each worker (`StoreStorage`, `resume()` after load) | `projects`                                                     |
| The `@alex/app/v1` API (registries for models, tools, sections, environments)     | `providers`: `auth.json`, login flows, models                  |
| Catalog storage, liveness counts                                                  | `settings`, `resources`, `titles`                              |
|                                                                                   | `codemode`, `coding-tools`, `search`                           |

The harness lives in base code so a reload never restarts it. Plugins contribute
models, tools, and prompt sections through registries, looked up at each use.

### Sign-in

Owner only, in base code (a plugin reload never signs anyone out). Adapted from p2's
`plugins/devices/owner-access.ts` and `src/runtime/owner-link.ts`:

- **Owner key:** `<ALEX_HOME>/owner-key` (0600, directory 0700), made at first start.
  It signs every session cookie. Whoever can read it is the owner.
- **Owner links:** one-time tokens, valid 10 minutes, kept in memory. A link is
  `<origin>/owner#<token>`: the token stays in the fragment, so it never reaches a
  server or proxy log. The page posts it on the same origin and is redirected to `/`.
  - At start the server prints a link for `http://127.0.0.1:<port>`, plus one for
    `ALEX_PUBLIC_URL` when set.
  - `npm run owner-link [origin]` mints one by reading the owner key, so only the
    server's user can run it.
  - **Settings → Devices → Add a device** shows a fresh link for the public origin as
    a QR code, with a countdown and a copy button. Scanning it with the phone signs
    the phone in.
- **Sessions:** a signed, `HttpOnly`, `SameSite=Lax` cookie per device (`Secure` on an
  HTTPS origin), 30 days, renewed on every app load. A session has an ID and a label
  (the browser and OS from the user agent, renamable).
- **Settings → Devices** lists sessions with their last use, signs out one device, or
  signs out all devices (a new owner key). Revocations persist in a 0600 file. Chord's
  `revokedBy({ device })` closes a revoked device's links at once.
- **Anonymous requests** get only the sign-in page (paste a token) and the public PWA
  files: manifest, icons, `sw.js`. Chord's HTTP denies everything else, the `/chord`
  link included.
- **Remote origins:** `ALEX_ALLOWED_HOSTS` (hostnames a proxy forwards with their
  `Host`, served as HTTPS) and `ALEX_PUBLIC_URL` (the origin owner links and the QR
  code use). Tailscale is one such proxy, documented as an example only. The server
  still binds to `127.0.0.1`.
- Not built: guests and sharing, local challenge sign-in for command-line clients.

### Credentials

Copied from p2 (`plugins/models/credentials.ts`, `src/runtime/locked-file.ts`, both
adapted from pi's `auth-storage.ts`):

- Credentials live in `<ALEX_HOME>/auth.json` (0600, directory 0700), pi's
  `auth.json` shape, outside every store.
- A `CredentialStore` over it takes a cross-process lock (`proper-lockfile`) for
  each `modify` and `delete`, and rereads the file before each `read`. pi-ai runs
  OAuth refresh inside `modify` and checks again under the lock, so concurrent
  workers refresh a token once.
- The server and every worker open the same file. Logins and logouts run on the
  server; refreshes run wherever a request needs one.
- The server watches the file, so the providers screen follows changes made by any
  process. The previous good contents are kept if the file becomes invalid.
- Secrets never reach the browser: contracts expose only provider status.

### Serving the UI

p2 doesn't use Chord's HTTP for its page (it serves its own esbuild bundle from its own
Node server). Alex serves the Vite build through routes a base facet contributes:

- `GET /assets/*`: `fileResponse` under `apps/web/dist`, with
  `Cache-Control: private, max-age=31536000, immutable` (Chord's default is
  `no-store`).
- `sw.js` and the web manifest with `no-cache`, and the icons with a day's cache.
- A `page: true` route for `/` and the app's client-side routes, answering
  `index.html`.
- Content security policy additions: `style-src 'unsafe-inline'` (Shiki, Base UI),
  `img-src data: blob:`, `font-src 'self' data:`, `worker-src 'self'`, and
  `manifest-src 'self'`. Vite's scripts are files, which `script-src 'self'` already
  allows.
- In development, Vite proxies `/chord` (WebSocket) and the download routes to the
  backend.

### Search

`search` plugin: an FTS5 table in a server-side SQLite file of its own (derived data,
rebuilt when its schema version changes), as p2's `plugins/search/db.ts`. Each worker
pushes user and assistant text after commits, with a cursor per conversation, so
catch-up after a crash repeats nothing. Results show the conversation and the matching
entry.

## Increments

### 1. Upgrade to 1.5.2

- Pin every `@earendil-works/*` package to exactly `1.5.2`. Move `JsonValue` to
  `/json` and the watch types to `/watch`.
- Read the Durable changelog for 1.5.1 and 1.5.2: grouped `Storage.commit`,
  per-conversation compaction settings, and `Tx.submission`.

### 2. Server on Chord

- Server host, store, `createHttp`, and the UI routes.
- Sign-in: owner key, owner links (printed at start and `npm run owner-link`), device
  sessions, the sign-in page, and Settings → Devices with Add a device (QR code).
- `@alex/app/v1` and `createPlugins` over `apps/backend/plugins`.
- Plugins `projects`, `settings`, `providers` (server side) with their contracts.
- The web app becomes a Chord client (`webSocketLink` at `/chord`, `HostProvider`,
  `useHold`, `useWatch`) for these screens.
- Delete Fastify, `origin-guard.ts`, `alex.sqlite`, and their routes.

### 3. Conversations in workers

- `createWorkers` for `Conversation({ id })`, with p2's limits and a liveness count
  (Durable tasks, calls under way, viewers) so busy workers stay up.
- The worker entry: its store, `StoreStorage`, the harness object, `Files`, and
  `resume()` after load.
- Plugins `conversations`, `chat`, `titles`, `resources`, `codemode`, `coding-tools`,
  and the worker side of `providers` (models over the shared `auth.json`).
- The catalog and the sidebar's live query.
- Delete `socket/hub.ts`, `lib/socket.ts`, `view-store.ts`, `durable.sqlite`, the
  in-memory index, and `packages/protocol`. `ConversationTranscript` stays; `Chat`
  exposes the window and an `entries` paging method.

### 4. UX patterns from p2

- Outbox for messages (`plugins/chat/outbox.ts`): send never waits for the connection,
  retries keep their `requestId`, a refused message goes back to the composer.
- Client-chosen IDs: `Conversations.create({ id })`; the page navigates at once.
- `useOptimistic` for rename, settle, model, and thinking. Methods await their own
  effects, so the answer arrives after its state (`docs/optimistic-ui.md` in p2).
- Composer drafts in a worker document, `usePageState` for scroll and half-typed
  input, unread marks, and the working status followed from Durable's task graph.

### 5. Search

The `search` plugin, its index, and the sidebar search box.

### 6. Hot reload

"Apply changes" in settings and `npm run reload`: the changed plugins, rolled out to the
server and then every worker. "Restart needed" when base code changed. Never on save.

### 7. Roadmap on the new base

With p2's plugins as reference code:

1. Compaction (`compact`, `abortCompaction`).
2. Settings → General.
3. Fork, branches, and reset (fork copies history into a new worker; persisted jobs).
4. Subagents (child conversations in the parent's worker).
5. Plan mode and approval gates (Durable signals and gates).
6. Git and worktrees.
7. Terminals and `!cmd`.
8. SSH workspaces.
9. Image uploads through `Files` with chunked `append`.

Later, optional: telemetry with a trace view, backup through the store outbox, and an
agent tool to apply changes behind an approval step.

## Conventions

- One store per host. App data and Durable commit together.
- Commands are contract methods. Idempotency is a job `key` or a `requestId` the
  method deduplicates.
- Methods that should feel instant await their own effects. Long work is a job.
- State outside Chord is followed with `self.follow`, never copied by a listener.
- Reload-safe: a root opened inside a method takes `withoutAbortSignal(ctx)`; work
  longer than a few seconds is a job.
- Validation lives in contract schemas. Internal code trusts its types.

`docs/architecture.md` is rewritten to these conventions in increment 2, and its
"API findings (1.5.0)" become 1.5.2's.

## Testing

- **Backend:** `node:test` with in-memory hosts, `testPlugin` for a plugin alone, and
  pi-ai's faux provider. A test per worker path: start, idle stop, crash restart, and
  retry. One test reloads a plugin while a conversation runs.
- **Web logic:** Vitest, as now.
- **Backend sign-in:** anonymous requests and links refused, link tokens single-use and
  expiring, cookie tampering refused, revocation closing live links, and signing out
  all devices.
- **Browser end-to-end** (Playwright, Chromium only, faux provider, temporary
  `ALEX_HOME`). Each test signs in through an owner link first. Each covers a path the
  others don't:
  1. First message: create, stream the answer, reload the page, see the history.
  2. Connection loss mid-stream: the outbox resends once, the stream resumes, nothing
     is duplicated.
  3. Worker crash: the conversation shows the error, Retry recovers it.
  4. Phone viewport: sidebar, composer, and navigation between two conversations.
  5. Hot reload (from increment 6): apply a plugin change while a conversation is
     open; it keeps streaming.

## Risks

- Chord v2 has changed its API between releases. Pin exact versions, and read the
  changelog on each bump.
- Alex serves a Vite build through Chord's HTTP, which p2 doesn't do. Increment 2
  proves it, including the PWA install from a phone through an HTTPS proxy.
- A cold conversation forks a process (about 300 ms). Measure it in increment 3.
- p2 is a moving prototype. Read its code for patterns and tests; don't vendor it.
