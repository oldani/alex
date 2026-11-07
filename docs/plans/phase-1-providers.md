# Phase 1: Providers

Goal: in Settings → Providers, a user adds Anthropic or OpenAI with an API key
or by signing in with their subscription (OAuth), sees which source is
active, and logs out. The composer's model and thinking pickers show real
models. Credentials live in `alex.sqlite`.

Depends on: Phase 0.

## Scope

In:

- `SqliteCredentialStore`, the `Models` instance, provider list.
- API key save, validation, removal.
- OAuth login bridge (HTTP + socket) for Anthropic (Claude Pro/Max) and
  OpenAI (ChatGPT subscription).
- `GET /api/models`, default model and thinking settings.
- Settings → Providers UI; model/thinking pickers fed by the API.
- Delete the hardcoded model and thinking lists.

Out: other providers (adding one later is a line in the provider list plus a
test), custom/OpenAI-compatible endpoints, per-conversation model switching
(Phase 3).

## References

- pi-ai README: Providers and Models, Auth, Credential Store, OAuth
  Providers.
- `ai/src/auth/types.ts`: `CredentialStore`, `Credential`, `AuthInteraction`,
  `AuthPrompt`, `AuthEvent`, `LoginOptions` (`getDeviceId`, `agentName`).
- `ai/src/auth/credential-store.ts`: `InMemoryCredentialStore` (the
  serialization pattern to copy).
- `ai/src/auth/oauth/anthropic.ts`, `openai-chatgpt.ts`,
  `callback-server.ts`: what the flows prompt and notify.
- `ai/src/models.ts`: `checkAuth`, `getAuth`, `getAvailable`, `login`,
  `logout`, `getSupportedThinkingLevels`.

## Decisions for this phase

- **Providers:** `anthropicProvider()` and `openaiProvider()` from their
  subpath imports, in a `PROVIDERS` list in `providers/registry.ts`. No
  `builtinModels()`.
- **Credentials table** (migration 2):

  ```sql
  CREATE TABLE credentials (
    provider_id TEXT PRIMARY KEY,
    type TEXT NOT NULL CHECK (type IN ('api_key', 'oauth')),
    value TEXT NOT NULL,          -- JSON Credential, including secrets
    updated_at INTEGER NOT NULL
  );
  ```

- **Secrets never leave the backend.** No API response, log line, socket
  message, or error message contains a key, token, or credential JSON. Add a
  Fastify log redaction for `key`, `apiKey`, `token`, `access`, `refresh`,
  `authorization`.
- **Env keys still work.** pi-ai resolves `ANTHROPIC_API_KEY`,
  `OPENAI_API_KEY`, etc. when nothing is stored. A stored credential wins.
  The UI shows the active `source`.
- **Device id:** `LoginOptions.getDeviceId` returns a UUID created on first
  use and stored in `meta` (`device_id`). `agentName: "alex"`.
- **Thinking levels** use pi-ai's names (`off`, `minimal`, `low`, `medium`,
  `high`, `xhigh`, `max`), filtered per model by
  `getSupportedThinkingLevels(model)`. The UI capitalizes them.
- **Defaults are settings:** `defaultModel` (`{ provider, modelId } | null`)
  and `defaultThinking` (`ModelThinkingLevel`, default `"medium"`). A new
  conversation uses them; if the default model has no auth, the composer
  picks the first available model and says so.
- **OAuth runs on the backend.** pi-ai's flows start a callback server on
  the backend host (`127.0.0.1`, provider-specific ports, for example 1455
  for Codex) and race it against a pasted code. On the PC, the provider's
  redirect to `localhost` reaches the backend and the login finishes by
  itself. From the phone, that redirect points at the phone's own
  `localhost` and fails, so the user copies the code or the final URL from
  the phone's browser and pastes it into Alex. The UI always shows the paste
  field, and says "On your phone? Paste the code or the page address after
  signing in." (Anthropic also has a copy-code flow that fits phones.)
- **One login at a time per provider.** Starting a second login for the same
  provider cancels the first.

## API (types in `packages/protocol/src/providers.ts`)

```ts
export type AuthMethod = {
  type: "api_key" | "oauth";
  name: string;
  subscription?: boolean;
  loginLabel?: string;
};
export type ProviderStatus = {
  id: string;
  name: string;
  methods: AuthMethod[];
  active?: { type: "api_key" | "oauth"; source: string }; // e.g. "stored credential", "OAuth", "ANTHROPIC_API_KEY"
  stored?: "api_key" | "oauth"; // what's in the credentials table, if anything
  error?: { code: "oauth" | "auth"; message: string }; // refresh failed, etc.
};
export type ModelInfo = {
  provider: string;
  id: string;
  name: string;
  contextWindow: number;
  maxTokens?: number;
  reasoning: boolean;
  thinkingLevels: ThinkingLevel[];
  input: ("text" | "image")[];
  cost?: {
    input: number;
    output: number;
    cacheRead?: number;
    cacheWrite?: number;
  }; // per million tokens
};
```

| Method | Path                            | Body / response                                                            |
| ------ | ------------------------------- | -------------------------------------------------------------------------- |
| GET    | `/api/providers`                | `ProviderStatus[]`                                                         |
| PUT    | `/api/providers/:id/api-key`    | `{ key }` → `ProviderStatus`. 422 `invalid_key` if the provider rejects it |
| DELETE | `/api/providers/:id/credential` | 204. Calls `models.logout(id)`                                             |
| POST   | `/api/providers/:id/login`      | → `{ loginId }`. Starts OAuth                                              |
| POST   | `/api/logins/:loginId/answer`   | `{ promptId, value }` → 204                                                |
| DELETE | `/api/logins/:loginId`          | 204. Cancels                                                               |
| GET    | `/api/models`                   | `ModelInfo[]` of available models (with auth)                              |
| GET    | `/api/settings`                 | `{ defaultModel, defaultThinking }` (only user-visible settings)           |
| PATCH  | `/api/settings`                 | partial of the same → the full object                                      |

Socket topic `{ kind: "login", loginId }` sends `LoginState` values:

```ts
export type LoginState =
  | { status: "running"; events: LoginEvent[]; prompt?: LoginPrompt }
  | { status: "done"; provider: ProviderStatus }
  | { status: "failed"; message: string }
  | { status: "cancelled" };
export type LoginEvent =
  | { type: "info"; message: string; links?: { url: string; label?: string }[] }
  | { type: "auth_url"; url: string; instructions?: string }
  | {
      type: "device_code";
      userCode: string;
      verificationUri: string;
      expiresInSeconds?: number;
    }
  | { type: "progress"; message: string };
export type LoginPrompt = { id: string } & (
  | {
      type: "text" | "secret" | "manual_code";
      message: string;
      placeholder?: string;
    }
  | {
      type: "select";
      message: string;
      options: { id: string; label: string; description?: string }[];
    }
);
```

Add new error codes: `invalid_key`, `provider_not_found`, `login_not_found`,
`prompt_not_found`.

Also add a `providers` socket topic sending `ProvidersSnapshot` (`{ providers:
ProviderStatus[]; models: ModelInfo[] }`) whenever a credential changes (save,
logout, login done, background refresh failure), so every open tab updates
both lists without a second request.

## Tasks

### 1.1 `SqliteCredentialStore`

`providers/credential-store.ts`, implementing pi-ai's `CredentialStore`:

- `read(id)`: select and `JSON.parse`; validate the shape (type tag plus
  required fields) and treat a corrupt row as absent, logging the provider id
  only.
- `list()`: `SELECT provider_id, type` only.
- `modify(id, fn, options)`: per-provider promise chain (copy
  `InMemoryCredentialStore.enqueue`). Inside: read the row, `await fn(current)`
  **with no transaction open**, `options.signal?.throwIfAborted()`, then
  upsert if `next !== undefined`. Return `next ?? current`. Emit a
  `credentials-changed` event.
- `delete(id)`: through the same chain; emit the event.

Tests: concurrent `modify` calls on one provider run one at a time (the
second sees the first's result); different providers run in parallel; abort
before write leaves the row unchanged; corrupt JSON reads as absent.

### 1.2 `Models` and provider status

`providers/models.ts`:

- `createModels({ credentials: store, identity: { attribution: { name:
"alex", url } } })`, then `setProvider` for each entry in `PROVIDERS`.
- Pass the same `models` to `openAgent` (Phase 0) so durable uses it.
- `providerStatus(id)`: from `provider.auth` build `methods`
  (`auth.apiKey?.name`, `auth.oauth?.name`, `isSubscription`,
  `loginLabel`); `checkAuth(id)` gives `active`; `store.list()` gives
  `stored`. A `ModelsError` with code `oauth` or `auth` becomes `error`.
- `modelInfo(model)`: map fields; `thinkingLevels =
getSupportedThinkingLevels(model)`.

Tests use a fake provider built with `createProvider` (or faux) so no
network is touched.

### 1.3 API key routes

- `PUT /api-key`: trim the key; reject empty. Validate before storing:
  1. Build the credential `{ type: "api_key", key }`.
  2. Validate with one cheap request. Use `models.completeSimple(model,
{ messages: [{ role: "user", content: "hi" }] }, { apiKey: key,
maxTokens: 1 })` on the provider's cheapest model (pick the lowest
     `cost.input`), with a 15 s timeout. A 401/403 response → 422
     `invalid_key` with the provider's message (stripped of the key).
     Network errors → 502 `provider_unreachable`; don't store.
  3. `store.modify(id, async () => credential)`.
- If an OAuth credential is stored, saving a key replaces it (one credential
  per provider). The UI confirms first.
- `DELETE /credential`: `models.logout(id)`.

Tests: valid key stored; invalid key not stored and 422; the key never
appears in the response or logs (assert on captured log output).

### 1.4 OAuth login bridge

`providers/logins.ts` keeps `Map<loginId, Login>` in memory:

- `start(providerId)`: cancel an existing login for that provider; create an
  `AbortController`; run `models.login(id, "oauth", interaction, {
getDeviceId, agentName: "alex" })` in the background.
- `interaction.notify(event)`: append to `events` (drop `info` `links`
  that aren't `https:`); publish the state.
- `interaction.prompt(p)`: create `{ id, ...p }` as the current prompt;
  return a promise resolved by `answer(promptId, value)`. If `p.signal`
  aborts (the callback server won the race), clear the prompt and reject.
- `auth_url` and `verificationUri` must be `https:` URLs; otherwise fail the
  login (`failed`, "Unexpected login URL").
- On success → `done` with the new `ProviderStatus`; publish `providers`.
  On error → `failed` with the error message. On cancel → `cancelled`.
- Expire a login 10 minutes after start (cancel it). Remove finished
  logins 60 s after they end.
- Any connected client may answer or cancel (Alex has one user), so a
  login started on the phone can be finished on the PC. The `loginId` and
  prompt ids are random UUIDs.

Tests with a fake OAuth provider (`createProvider` with an `oauth` whose
`login` notifies `auth_url`, prompts `manual_code`, and returns a
credential): start → state has the URL and a prompt → answer → `done` and
the credential is stored; cancel → `cancelled` and nothing stored; prompt
signal abort clears the prompt.

### 1.5 Models and settings routes

- Settings (in `settings/settings.ts`): `defaultModel` (schema:
  `{ provider: string, modelId: string } | null`, default `null`),
  `defaultThinking` (enum of thinking levels, default `"medium"`).
- `GET /api/models`: `await models.getAvailable()` → `ModelInfo[]`, sorted
  by provider then name. Not cached: availability is a local auth check.
- `PATCH /api/settings`: validate `defaultModel` exists in the catalog
  (`models.getModel`), else 400 `bad_request`.

### 1.6 Settings → Providers UI

In `components/settings-modal.tsx` (rebuild the Providers section, keep the
dialog shell):

- List from the `providers` socket topic (initial `GET /api/providers` is
  fine if simpler). Each row: name, status badge (`Connected · OAuth`,
  `Connected · ANTHROPIC_API_KEY`, `Not connected`, or the error), and
  actions.
- **API key:** a password input + Save. Pending state on the button; inline
  error under the input for `invalid_key` and `provider_unreachable`. On
  success the input clears and the status updates.
- **Sign in:** opens a dialog subscribed to the login topic:
  - `auth_url`: an "Open sign-in page" button (`window.open(url,
"_blank", "noopener")`) and the URL as copyable text; the instructions.
  - `device_code`: the code in large monospace with Copy, the verification
    link, and the expiry countdown.
  - `progress`/`info`: a status line.
  - prompt: the matching input (`manual_code`/`text`: text field; `secret`:
    password; `select`: radio list) with Submit.
  - `done`: close the dialog and show a "Connected" state in the row.
  - `failed`: the message and Try again. `cancelled`: close.
  - Closing the dialog while running cancels the login.
- **Log out / Remove key:** confirm, then `DELETE`.
- Env-sourced auth shows "From environment variable NAME" and no remove
  button (it can't be removed from Alex).
- Follow `better-writing` for copy, `ui-polish` for states.

### 1.7 Model and thinking pickers

- A `useModels()` hook (fetch `/api/models`, refetch when `providers`
  changes) and `useSettings()`.
- The composer's model `Select` lists models grouped by provider; the
  thinking `Select` lists the selected model's `thinkingLevels` and hides
  when it's only `["off"]`. Changing the model clamps thinking
  (`clampThinkingLevel` logic: pick the nearest supported level).
- Empty state when no model is available: the composer is disabled with
  "Connect a provider to start" and a button opening Settings → Providers.
- Shortcuts ⌘⇧M / ⌘⇧T cycle through the real lists.
- **Delete** `models`, `defaultModel`, `thinkingLevels`, `defaultThinking`,
  and the `Model`/`ThinkingLevel` types from `features/workspace/data.ts`.
  The mock store still needs a model value until Phase 3; give its `send` a
  `{ provider, modelId }` and thinking string instead.
- Settings → General: default model and default thinking selects (PATCH
  settings).

## Definition of done

- With no env keys, a user can connect Anthropic by API key and OpenAI by
  ChatGPT sign-in, see both as connected, see their models in the composer,
  and log out of each.
- Restarting the backend keeps the credentials; an expired OAuth token is
  refreshed on the next `getAuth` without user action.
- Tests from 1.1–1.5 pass; no test hits the network.
- `grep` finds no hardcoded model names in `apps/web/src`.
- No secret appears in API responses or logs (tested).
- READMEs updated (how to connect a provider; env vars still work).

## Notes

- Implemented tasks 1.1–1.7 with migration 2, persistent credentials, shared
  Models, HTTP/socket login bridge, settings, and live provider/model UI.
- Checked the installed pi-ai 1.5.0 declarations and implementation against the
  scratch source checkout. User messages require `timestamp`, so the one-token
  validation request includes it. SDK HTTP rejections occur before
  `onResponse`; validation also captures status through the supported `fetch`
  override, so 401/403 reliably map to `invalid_key`.
- Upstream error details are not forwarded: SDK/OAuth errors can contain token
  response bodies. Responses use safe actionable messages instead. Auth URLs,
  device codes, and prompt instructions are the intended public login data.
- `checkAuth` checks credential metadata without refreshing OAuth. The store
  reports failed refresh mutations separately, allowing the providers topic to
  publish a reconnect error without exposing the upstream exception. Successful
  refresh writes invalidate the models cache and clear the error.
- The default request attribution URL is the local app address
  `http://localhost:3000`; no public repository URL is configured.
- Automated checks: format/lint, typecheck, backend node:test, web Vitest, and
  production build. Fake providers cover serialized writes, abort, corruption,
  restart persistence, env precedence, key rejection/transport errors, OAuth
  answer/cancel/race, concurrent login replacement, token refresh locking,
  settings/catalog validation, cache invalidation, cross-tab socket updates,
  and secret-free responses/logs. No test calls a model service.
- Built-UI Chromium smoke checks used a temporary fake provider: API key save,
  live status, saved defaults after reload, OAuth manual answer, logout, cancel,
  and disabled composer. No browser errors; no horizontal overflow at 390px.
- Review follow-up: `providers/service.ts` owns the credential store, `Models`,
  status, API-key validation (`saveApiKey`), logout, and serialized snapshots.
  The store reports changes through constructor callbacks instead of an
  `EventEmitter`. `createApp` accepts `providers` (and `authContext`) only, so
  tests use the same SQLite-backed `Models` as production. `configured` was
  dropped from `ProviderStatus` (it equals `!!active`), and the 30 s models
  cache was removed. Key validation reads the HTTP status only through the
  `fetch` override; the fake provider routes through `options.fetch` like real
  adapters. The login dialog cancels only on an explicit close, so React
  StrictMode's remount no longer cancels sign-in in development.
- Manual verification still pending: real Anthropic/OpenAI credentials and
  subscription sign-in, callback completion on the PC, pasted redirects from a
  physical phone, and the Phase 0 Tailscale/PWA checks. No real account was used
  during implementation.
