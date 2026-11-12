# Phase 2: Chord server and sign-in

Depends on: phase 1. Unblocks: phase 3.

## Goal

The backend becomes a Chord v2 server host. Its HTTP is Chord's `createHttp`, its data
is one Chord store, and its features are plugins. Owner sign-in is built in. The web
app talks to the server over one Chord link for settings, projects, and providers.

Fastify, the REST routes, the socket hub, and `alex.sqlite` are removed in this
phase. Conversations stop working until phase 3 moves them into workers: no interim
adapter. Leave the old conversation code (`agent/`, `packages/protocol`) in place,
unreferenced by the server, for phase 3 to move or delete. Keep its tests compiling
or mark them skipped with a "phase 3" note.

## References

All paths are under `../pi` (see [The pi repository](README.md#the-pi-repository)).

- Chord (`../pi/packages/chord/`): `src/node/http/README.md` (routes,
  authenticators, links, security baseline), `src/node/http/file.ts`
  (`fileResponse`), `src/node/plugins/README.md`, `docs/plugin-authoring.md`,
  `src/react/README.md`, `src/store/README.md`. Examples in `test/examples/`:
  `20-tables.ts`, `21-persisted-documents.ts`, `35-plugins`, `40-http`,
  `48-http-baseline`, `49-plugin-api`, `52-test-plugin`.
- p2 (`../pi/apps/p2/`): `src/runtime/chord.ts` (typed `createHost`/`defineFacet` wrappers, `keyedRegistry`,
  `serveKeyed`, `followNative`), `src/hosts/plugins.ts` (plugin component),
  `src/hosts/host-packages.ts` (host packages), `src/runtime/host-dirs.ts` (private
  directories and stores), `plugins/devices/owner-access.ts` (owner key, tokens,
  cookies, revocations), `src/runtime/owner-link.ts`, `plugins/models/credentials.ts`
  and `src/runtime/locked-file.ts` (`auth.json`), `src/hosts/principals.ts`
  (`contentSecurityPolicy`), `src/runtime/refs.ts` (UI reference helpers).

## Steps

### 2.1 The API package `@alex/app`

- Create `packages/app/package.json`: `"name": "@alex/app"`, `"private": true`,
  `"type": "module"`, and `exports`: `./v1`, `./v1/node`, `./v1/server`, and
  `./v1/worker` point into `apps/backend/src/app/v1/{index,node,server,worker}.ts`.
  Add it to the root `workspaces`.
- `app/v1/index.ts` (browser-safe, every kind): re-exports what plugins use from
  `@earendil-works/chord` (`remote`, `local`, `method`, `defineFacet` wrapped as
  below, `defineState`, `defineTable`, `query` helpers, `invalid`, `forbidden`,
  `PluginError`, `constant`) and from `@earendil-works/pi-schema` (builders,
  `Static`). It also exports Alex's host kinds, identities, and helpers.
- `app/v1/node.ts`: Node-only helpers (paths under `ALEX_HOME`, git, the file
  lock, `auth.json`). `app/v1/server.ts`: server-only registries and objects (`Http`
  re-export, `ServerInfo`). `app/v1/worker.ts`: empty in this phase.
- Typed wrappers, as p2's `src/runtime/chord.ts`: `type AlexPrincipal`,
  `createHost` with `principalKey` and `revokedBy`, `defineFacet<AlexPrincipal>`,
  `Ctx`, `Self`, `keyedRegistry`/`serveKeyed`, `followNative`, `inVariant`/
  `expectVariant`, `signalOf`, `until`, and `hostErrorText`. Copy what is needed,
  and only that.

### 2.2 Host kinds and identities (`apps/backend/src/hosts/`)

```ts
export const Server = hostKind("server");
export const Conversation = hostKind("conversation", { id: str() }); // used in phase 3
export type AlexPrincipal =
  | { readonly kind: "owner"; readonly device: string }
  | { readonly kind: "server" }
  | {
      readonly kind: "worker";
      readonly conversation: string;
      readonly generation: number;
    };
export type Revocation =
  | { readonly device: string }
  | { readonly owners: true };
```

- `principalKey`: `owner` → `"owner"` (every device of the owner shares objects),
  `server` → `"server"`, `worker` → `` `worker:${conversation}` ``.
- `revokedBy`: an owner carries `[{ device }, { owners: true }]`; others carry `[]`.
- `serverHost = () => Server()`; `conversationHost = ({ conversation }) =>
  Conversation({ id: conversation })`.
- `isOwner(principal)`. Methods of owner-facing contracts check it (`forbidden`),
  and remote contracts give non-owners no variant.

### 2.3 Server start (`apps/backend/src/server.ts`)

In order:

1. Read config (`config.ts`, kept): `ALEX_HOME`, `HOST` (default `127.0.0.1`), `PORT`,
   `ALEX_ALLOWED_HOSTS`, `ALEX_PUBLIC_URL` (new, optional, an `https:` origin),
   and `ALEX_WEB_DIST`. Refuse a non-loopback `HOST` as today.
2. Prepare `ALEX_HOME` (0700). Take a process lock (`processLock` from
   `@earendil-works/chord/workers`, name `alex:server:<realpath home>`). A second
   server on the same home is refused after a 1 s wait.
3. Open the server store: `<home>/server/store.sqlite` through `privateDirectory`
   and `privateStore` (`@earendil-works/chord/app/files`), then `openStore(sqliteBackend(
   await openNodeSqliteDatabase(path)), ctx)`.
4. `createHost<AlexPrincipal>({ address: Server(), principal: { kind: "server" },
   store, compression: nodeCompression, onError })`.
5. `createHttp(host, { listen: { host, port }, links: { path: "/chord", options: {
   maxPayload: 4 MiB } }, onError })`.
6. `createPlugins({ roots: [{ path: apps/backend/plugins, required: true }], base:
   [apps/backend/src], api: { name: "@alex/app", versions: ["v1"] }, kinds: {
   server: { platform: "node", hostPackages: [...] }, worker: { platform: "node",
   hostPackages: [...] } }, onError })`. Host packages (a `host-packages.ts`, as
   p2's) are `@alex/app/v1*` and every `@earendil-works/*` module a facet imports
   (pi-ai, pi-ai/models, pi-durable, pi-durable/tools, pi-durable/codemode,
   pi-durable/env, pi-durable/env/node, pi-codemode, pi-env, pi-schema), plus `yaml`
   and `ignore`. Plugins bundle nothing that is a host package.
7. `plugins.load(host, { kind: "server", core, modules }, ctx)`, where `core` holds
   `{ name: "chord.http", facet: http.facet }`, `{ name: "chord.app.files", facet:
   filesFacet(<home>/server/files) }`, and `{ name: "@alex/core", facet: serverCore
   }`. The core facet serves `ServerInfo` (local, host lifetime: `home`, `port`,
   `publicUrl`, `allowedHosts`) and contributes `Http` hosts, the auth routes, the
   web routes, and the authenticator (2.4, 2.6).
8. Wait for `http.listening(ctx)`. Print the owner links (2.4). On `SIGINT` or
   `SIGTERM`: `http.close`, then `host.close`, `store.close`, and `plugins.close`, in
   that order.

`apps/backend/package.json` scripts: `dev` runs `node --watch --conditions=source
--experimental-strip-types src/server.ts` (or `tsx watch` if strip-types can't resolve
the workspace sources; check against Node ≥ 22.19). `start` runs the same without
`--watch`. Remove `@fastify/*`, `fastify`, and the `tsc` build of the backend if the
backend runs from source, as p2 does. Keep `typecheck`.

### 2.4 Sign-in (`apps/backend/src/auth/`)

Adapt p2's `OwnerAccess` (`plugins/devices/owner-access.ts`, with an attribution
header) as `owner-access.ts`, keeping what Alex needs:

- **Files:**
  - `<home>/owner-key`: 64 hex characters, made on first start (0600).
  - `<home>/owner-revoked.json`: `{ [sessionId]: expires }`.
  - `<home>/devices.json`: `{ [sessionId]: { label, created, lastUsed } }`, written
    at most once a minute per session.

  Write every file atomically: a temporary file with `wx` and 0600, then rename.
  Drop p2's cookie-version migration and the local-challenge parts.
- **Tokens:** `issueToken()` returns 32 random bytes in hex, stored hashed with an
  expiry of 10 minutes; at most 32 pending, oldest dropped. `claim(token)` uses one
  up.
- **Session cookie:** name `alex_owner_<port>`. The value is
  `<id>.<expires>.<hmac(key, port:id.expires)>`, with `HttpOnly; SameSite=Lax;
  Path=/; Max-Age=2592000`, and `Secure` when the request's provenance is
  `remote`. `session(request)` checks format, expiry, revocation, and signature
  (`timingSafeEqual`).
- **Routes:** contributed by the core facet to `Http`.
  - `GET /owner` (`public`, `page`): a tiny page whose inline script (with
    `request.nonce`) reads `location.hash`, clears it, and POSTs `{ token }` to
    `/owner`, then goes to `/`.
  - `POST /owner` (`public`): claim the token. Answer 303 to `/` with `Set-Cookie`, or
    403. The label comes from the `User-Agent` (browser and OS, e.g. "Safari on
    iPhone").
  - `GET /signin` (`public`, `page`): a page with a token field that posts to
    `/owner`.
  - `POST /signout`: revoke this device's session, clear the cookie, and redirect to
    `/signin`.
- **Authenticator:** `self.contribute(Authenticators, (request) =>
  session(request) ? { kind: "owner", device: id } : undefined)`. On an app load
  (`GET` of the page route), renew a cookie older than a day.
- **Devices contract** (plugin `devices`, server facet; it calls base code through
  `@alex/app/v1/server`'s `OwnerAccess` native registry, as p2's `DeviceAccesses`):
  `remote("alex.devices", { hostAddress: serverHost, variants: { owner: { state: {
  devices: arr(Device), current: str() }, methods: { addLink: method(undefined,
  obj({ url: str(), expires: num() })), rename: method(obj({ id, label })),
  signOut: method(obj({ id: str() })), signOutAll: method() } } } })`.
  - `addLink` mints a token and returns `${publicUrl ?? origin}/owner#${token}`.
  - `signOut` revokes the session and calls `host.revoke({ device: id })`, which
    closes that device's links.
  - `signOutAll` replaces the key, clears revocations and devices, and calls
    `host.revoke({ owners: true })`.
- **Startup output:** print `Alex: open http://127.0.0.1:<port>/owner#<token>`, plus
  the same for `ALEX_PUBLIC_URL` when set. Write the newest token to
  `<home>/owner-token.txt` (0600) for headless use.
- **`npm run owner-link [origin]`** (root script → `apps/backend/scripts/owner-link.ts`):
  reads `<home>/owner-key` and calls `POST /owner/mint` on loopback with an HMAC of
  a server-issued challenge, as p2's `local-owner.ts` does. It prints
  `<origin>/owner#<token>`. This is the only local-challenge path Alex keeps, and
  it only mints links.
- **Public files:** the manifest, icons, `sw.js`, and `registerSW.js` are served
  `public`, so a phone can install the app before signing in.

### 2.5 `auth.json` credentials

- Adapt p2's `LockedFile` (`src/runtime/locked-file.ts`) and `FileCredentials`
  (`plugins/models/credentials.ts`) into `apps/backend/src/app/v1/node/credentials.ts`.
  Add the dependency `proper-lockfile` and `@types/proper-lockfile`. The file is
  `<home>/auth.json` (0600). Keep pi's `auth.json` shape and the `!command` /
  `$ENV` key resolution only if `resolveConfigValueUncached` is copied too;
  otherwise accept literal keys only (decide by what the current
  `SqliteCredentialStore` supports: literal keys).
- The server watches the file (`fs.watch` on its directory) and reloads it when it
  changes. If the file becomes invalid, the last good contents are kept and an
  error is shown on the providers screen.
- Delete `providers/credential-store.ts` and its tests. Port the lock behavior tests
  from p2 (`../pi/apps/p2/test/p2/login.test.ts` has concurrent-refresh cases) where they apply.

### 2.6 Serving the web app

Base code, contributed by the core facet:

Production only (`npm start` after `npm run build`). In dev, Vite serves the page
(below). Files are read from `ALEX_WEB_DIST` (default `apps/web/dist`) at each
request, so a rebuild needs no server restart, as with `@fastify/static` today.

- `apps/backend/src/web/routes.ts` contributes one route per kind of file below.
  Every file answer is `fileResponse(join(dist, path), { root: dist, mime:
  mimeOf(path) })`:
  - `root: dist` refuses a path that escapes `dist`, symbolic links included (403).
  - A missing file is 404.
  - `mimeOf` is our table: `fileResponse`'s own has no `.js` or `.css`. Cover
    `.js`/`.mjs` (`text/javascript; charset=utf-8`), `.css`, `.html`, `.json`,
    `.webmanifest` (`application/manifest+json`), `.png`, `.svg`, `.ico`,
    `.woff2`, and `.txt`.
  - The cache header goes in the response's `headers`, which override the
    baseline's `no-store`.
  - Don't pass `inline`: it adds a `sandbox` CSP, which breaks scripts.
- **Content-Disposition:** Chord sends every `bytes` answer with
  `Content-Disposition: attachment`. Browsers ignore it for scripts, stylesheets,
  images, and fonts a page loads; Chord's own web surface serves its bundles the same
  way. Prove it in this phase: the built page loads, styles apply, and the service
  worker registers. If the service worker or manifest is refused, serve those
  two files as text with `{ kind: "html", body, headers: { "Content-Type": … } }`
  (`html` answers honor a `Content-Type` header).
- `GET /assets/*`: `Cache-Control: private, max-age=31536000, immutable` (Vite names
  these files by content).
- `GET /sw.js`, `GET /registerSW.js`, `GET /workbox-*.js`, and
  `GET /manifest.webmanifest`: `public`, `Cache-Control: no-cache`. Icons
  (`/icon-*.png`): `public`, a day's cache.
- `GET /` and the client routes (`/c/:id`, `/new`, and every route `wouter` defines):
  `page: true`. They read `dist/index.html`, add the nonce (next point), and answer
  it as `html` with `Cache-Control: no-cache`. A path with a file extension that
  matches no file is a 404, never `index.html` (today's rule).
  Anonymous requests get a redirect to `/signin` instead (the route stays
  non-public; the 401 handler for page routes redirects).
- `index.html` has an inline theme script. Either give it the response's nonce by
  rewriting `<script>` to `<script nonce="…">` when serving, or move it to
  `public/theme.js`. Prefer the nonce: the script must run before CSS to avoid a
  flash.
- CSP additions (`csp` in the `Http` contribution), from p2's
  `contentSecurityPolicy`: `style-src 'self' 'unsafe-inline'`, `img-src 'self' data:
  blob:`, `font-src 'self' data:`, `worker-src 'self'`, `manifest-src 'self'`.
- Vite dev server: proxy `/chord` (with `ws: true`), `/owner`, `/signin`, and
  `/signout` to `127.0.0.1:3000`. Proxying keeps the page same-origin, so the
  browser sends the cookie. Development sign-in: open the printed
  `http://localhost:5173/owner#…`, which needs `localhost:5173` handled as loopback.
  Check that Chord's admission treats a proxied loopback request as local; if not,
  add `ALEX_ALLOWED_HOSTS=localhost:5173` in `.env.example` for dev.

### 2.7 Plugins of this phase

Each plugin has `package.json` (`{ "name": "@alex/<name>", "private": true, "type":
"module" }`), `contract.ts`, and `server.ts`. Each server object that owns data is a
`local` type with empty params, so it lives with the host and may have tables. A
`remote` owner view exposes it to the browser: the shared store with a
per-principal view (design §6).

| Plugin      | Server data                                                                               | Contract (remote, `hostAddress: serverHost`, variant `owner`)                                                                                                                                                  |
| ----------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `settings`  | Table `settings` (`key`, `value` json), live query                                        | `Settings`: state `values`; methods `set({ key, value })`. Keys and schemas from `settings/settings.ts`.                                                                                                       |
| `projects`  | Table `projects` (current columns of `projects/store.ts`), live query ordered by last use | `Projects`: state `projects`; methods `add`, `rename`, `remove`, `touch`, `git({ id })`, `branches({ id })`, `directories({ path })`, `files({ id, query })`.                                                  |
| `providers` | `auth.json` (2.5), followed with `followNative`; login flows in memory                    | `Providers`: state `statuses`, `models`; methods `setApiKey`, `logout`, `startLogin({ provider }) → { id }`. `Login { id }`: state `{ status, step?, events }`; methods `answer({ step, value })`, `cancel()`. |
| `resources` | The resource loader (`resources/*`, moved into the plugin), a native                      | `Resources`: methods `list({ projectId })` (commands, skills, templates for the composer). File search for a draft's project moves to `Projects.files`.                                                        |
| `devices`   | `OwnerAccess` (base) through a native registry                                            | `Devices` (2.4).                                                                                                                                                                                               |

- Logins follow design §20 ("Flows kept by their owner"): the flow is state of
  `Login { id }`, pi-ai's `prompt` callback stays inside the owner, and a late or
  second answer to a step that's gone is refused. Port `providers/logins.ts`'s
  behavior and its tests.
- Errors: refused input throws `invalid("args", message)`, owner checks throw
  `forbidden`, and domain errors throw `new PluginError(code, message)` with the codes
  from `@alex/protocol`'s `errors.ts` (`project_exists`, `not_git`, …). Those codes
  move into `@alex/app/v1` as a string union.
- Plugin facets never import `node:fs` paths from `import.meta`. They read
  `ServerInfo.home` from `self.get(ServerInfo, {})` and use `pluginFile` for their
  own files.

### 2.8 Remove the old server

Delete `app.ts`, `routes/`, `socket/`, `http/`, `db/`, `settings/meta.ts`, and
`providers/credential-store.ts`, along with their tests. Remove `fastify`,
`@fastify/static`, and `@fastify/websocket` from `apps/backend/package.json`. The web
app's conversation screens stay but can't load (no `/api`). Show the conversation
page's error state; don't add stubs.

### 2.9 Web app

- Add `@earendil-works/chord` (already a dependency) imports from `/react`, and
  `@alex/app` as a workspace dependency.
- `src/lib/chord.ts`: one client host (`createHost<AlexPrincipal>({})`, no address).
  `host.load([], ctx)`, then `host.connect(webSocketLink(new WebSocket(<origin
  ws>/chord)), { principal: { kind: "server" } }, ctx)`. Reconnect with backoff
  when the socket closes, as p2's `src/web/reconnect.ts` does. Expose connection
  state for `ConnectionBanner`.
- Wrap `App` in `HostProvider`. Settings, projects, providers, login, and devices
  screens use `useHold(Contract, params)` and `useWatch(ref?.member)`, and call
  methods with `BACKGROUND_CONTEXT`.
- Delete `features/projects/api.ts`, `features/providers` fetches, the settings
  fetch code, and `features/providers/schemas.ts` (types come from contracts).
- **Settings → Devices** (new screen in `settings-modal.tsx`, ours, shadcn):
  - The device list: label, created, last used, and "This device".
  - Rename, Sign out, and **Sign out all devices** (confirm dialog).
  - **Add a device:** calls `addLink`, then shows the URL as a QR code (add
    `qrcode`, render to a canvas or SVG), a 10-minute countdown, Copy, and
    "Generate new". When `ALEX_PUBLIC_URL` is unset, show a note that the link only
    works from this machine.
- A page reload on a newer contract: when a hold fails with `contract_mismatch` or
  the link closes with a protocol mismatch, reload the page once (guard with
  `sessionStorage` so it can't loop).

### 2.10 Docs

Rewrite `docs/architecture.md` for the new base:

- Hosts and links, data ownership (one store per host, `auth.json`, owner files),
  and transport (contracts over `/chord`).
- Security (owner sign-in, Chord's admission, CSP), conventions (the shared rules in
  `README.md` of this folder), and testing.

Update `README.md` (sign-in, `npm run owner-link`, `ALEX_PUBLIC_URL`, proxies, with
Tailscale as an example) and `apps/backend/.env.example`.

## Tests

- **Sign-in** (`node:test`, an in-memory or temporary-home server, Chord's
  `http.fetch(new Request(...))` without a listener):
  - An anonymous `GET /` is a redirect to `/signin`; an anonymous `/chord` upgrade
    is 401; anonymous public files are 200.
  - An owner link token works once, and fails after 10 minutes (injected clock); a
    tampered or expired cookie is anonymous.
  - `signOut` closes that device's live link, and other devices stay.
    `signOutAll` closes every link, and old cookies stop working.
  - A request with a foreign `Origin`, or an unknown `Host`, is refused.
- **Plugins:** `testPlugin` for each plugin with stubs, plus contract tests through a
  memory link and a client host:
  - `Projects`: add, rename, remove, git, and branches (port `projects.test.ts`).
  - `Settings`: set and its validation.
  - `Providers`: API key, logout, a login flow with the faux provider's OAuth
    fixture (port `providers/*.test.ts`).
  - `Devices`.
- **Credentials:** two processes refreshing the same OAuth credential refresh once.
  Port p2's case (`../pi/apps/p2/test/p2/login.test.ts`): two `FileCredentials` on one
  file with a slow refresh.
- **Web files:** with a built `dist` in a temporary directory:
  - `/assets/x.js` has the JS type and the immutable cache.
  - `/../owner-key` and a symbolic link out of `dist` are refused.
  - `/c/abc` answers `index.html` with the nonce on its script.
  - `/missing.js` is 404.
- **Web:** Vitest for the QR link countdown and the reconnect backoff.

## Acceptance

- `rg "fastify" apps packages --glob '!**/node_modules/**'` finds nothing.
- `alex.sqlite` is no longer created; `server/store.sqlite`, `owner-key`, and
  `auth.json` are.
- From a fresh `ALEX_HOME`, after `npm run build && npm start`:
  1. Open the printed link.
  2. Connect a provider and add a project.
  3. On a second browser, use **Add a device**: scanning or opening the link signs
     it in.
  4. **Sign out** on the first closes its live connection at once.

  Sending messages is expected to fail until phase 3.
- All four checks pass.

## Commits

1. `feat(backend): @alex/app API and Chord server host`: 2.1–2.3 and 2.8.
2. `feat(auth): owner sign-in with device sessions`: 2.4, 2.6.
3. `feat(providers): auth.json credentials under a file lock`: 2.5.
4. `feat: settings, projects, providers, resources as plugins`: 2.7, 2.9 (except
   devices).
5. `feat(web): devices settings with add-a-device QR`: the devices plugin and screen.
6. `docs: architecture for the Chord server`: 2.10.
