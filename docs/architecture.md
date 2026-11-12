# Architecture

Alex is a web UI for a pi-style coding agent, built on `@earendil-works/pi-durable`,
`pi-ai`, `pi-env`, and `chord` (pinned at exactly `1.5.2`; experimental). It runs
on the user's PC and is reached from the phone over Tailscale.

```text
phone      ── https://<pc>.<tailnet>.ts.net ──▶ tailscale serve ─┐
PC browser ── http://localhost:3000 ────────────────────────────┤
                                                                ▼
apps/backend (Fastify, one process, 127.0.0.1:3000)
  ├─ built web app, /api (commands), /api/socket (live views)
  ├─ Models (pi-ai) + SqliteCredentialStore
  ├─ Harness (pi-durable) ── durable.sqlite
  └─ Alex store ── alex.sqlite
<ALEX_HOME> (default ~/.alex, 0700)
  alex.sqlite      0600: projects, settings, credentials, meta
  durable.sqlite   0600: every conversation (durable's schema)
  scratch/<uuid>/  cwd of each conversation without a project
```

## Data ownership

Each fact lives in exactly one database; nothing is written to both in one step.

| Fact                                                 | Owner                                     |
| ---------------------------------------------------- | ----------------------------------------- |
| Transcript, runs, model, thinking, cwd, usage        | durable built-in documents                |
| Title, project id, scratch flag, settled, deleted    | `alex.conversation` doc (written in init) |
| Projects, settings, credentials, meta (OAuth device) | `alex.sqlite` (chord migrations)          |
| Sidebar list and search                              | in-memory index rebuilt from durable      |

- Alex never queries durable's tables. `durable.sqlite` holds no secrets.
- Durable can't delete conversations. Delete sets `deleted`, aborts the run, and
  removes a scratch folder. A deleted conversation can't be reopened.
- Status: `working` (`pi.live.run` present), `waiting` (idle), `settled`.
- Conversations keep their project id after the project is removed ("project
  removed") and still run in their stored cwd.
- Credentials are plaintext in a 0600 file, like pi's `auth.json`. `modify` is
  serialized per provider in process and never holds a transaction across
  the callback. Secrets never leave the backend.
- Alex reads no pi credentials or settings.

## Transport

Commands are HTTP POSTs carrying a `requestId` (idempotent retries). Live state is
one WebSocket: `watch.value`, then each commit's ops, applied with `chord/delta`.
`ConversationTranscript` handles paging and resume. The `conversation` topic also
mounts the Alex doc via `harness.watchDoc`. Errors are
`{ "error": { "code", "message" } }`, with codes in `@alex/protocol`.

## Security

Single user, no login: Tailscale decides who reaches the PC.

- Bind to `127.0.0.1`. Publish with `tailscale serve` (HTTPS is needed for the
  PWA). Never use `0.0.0.0` or Funnel.
- Allowed host names: `localhost`, `127.0.0.1`, `[::1]`, plus
  `ALEX_ALLOWED_HOSTS`. Every request's `Host` must match (`forbidden_host`).
  Every upgrade and every non-GET/HEAD/OPTIONS request needs a matching `Origin`
  (`forbidden_origin`). A missing Origin is rejected. This blocks malicious
  websites and DNS rebinding, but not other local programs.

## Conventions

- Only `apps/backend/src/agent/` imports pi-durable. `agent/index.ts` is its
  public surface. Durable errors are translated in `agent/errors.ts` and mapped
  to the wire in `http/errors.ts`.
- Validate at the boundary (HTTP, socket, settings, files) with
  `@earendil-works/pi-schema`. Internal code trusts its types.
- `packages/protocol` contains types only. Runtime schemas are checked with
  `true satisfies Equals<Static<typeof schema>, WireType>`.
- Say "conversation", not "thread".
- Tests: backend uses `node:test` + `tsx`, Fastify `inject`/`injectWS`, a temp
  `ALEX_HOME`, and pi-ai's faux provider. Never call real model APIs. Non-UI web
  logic uses Vitest.
- Migrations are append-only. Never edit a shipped one.
- When using a pi package API, check it against `node_modules/@earendil-works/*`.
  Pi source: <https://github.com/earendil-works/pi>. Clone it outside the repo.
- Update `README.md` and `apps/web/README.md` when behavior or config changes.

## API findings (1.5.2)

- Durable IDs are branded **numbers**. Routes and replies use decimal strings,
  validated and decoded in the agent module. Views keep native numeric IDs.
- `defineDoc()` tokens expose their kind via `definition.kind`. The index compares
  `"alex.conversation"`.
- Entry pages return an object cursor. HTTP uses inclusive
  `minEntryId`/`maxEntryId` + `order`.
- `resume()` is sync. Watch listeners must be async.
- Shell `structuredOutput` is program-only. An `afterTool` hook copies it into
  `details`.
- `ConversationTranscript` is browser-safe (+1.4 kB gzip).
- Codemode: one `CodemodeSandbox` (256 MiB per VM) per agent, closed before the
  Harness so running scripts replay on the next start. Nested calls render from
  `pi.live.nestedTools` while running, then from the result's `details.calls`.
  Nested slot arguments are raw JSON before validation, not necessarily objects.
  The compact web preview keeps recent calls and the total failed-call count
  visible; expansion reveals the full script, calls, errors, and output.
- pi-ai attribution is disabled because there's no public repo URL.
- pi-env `listFiles` uses a lazy local daemon. On failure it warns once and falls
  back.

## Behavior notes

- Every conversation is ownerless. The first message creates it
  (`POST /api/conversations` creates and submits). If the first admission fails,
  the conversation is deleted.
- Titles: first line (80 chars), then an `alex.title` run-end task asks the
  cheapest text model of the provider. A user rename stops it.
- Enter while busy steers. Alt+Enter queues a follow-up. Esc stops the run.
- The harness reopens once, 1 s after a failure. Another failure more than 60 s
  later is retried again.
- Context files: every ancestor up to `/`, plus `<ALEX_HOME>/AGENTS.md`,
  deduplicated by realpath.
- Skills: `<ALEX_HOME>/skills` (pi layout), `~/.agents/skills`, and project
  `.agents/skills`. Project skills win name collisions.
- Prompt templates and `/skill:name` expand when a message is admitted.
  Built-ins (`/model`, `/thinking`, `/settle`, `/rename`) win.
- Resources are fingerprinted by stat and reloaded at most every 2 s.
- Not built: image uploads, project trust (`projects.trusted` is unused),
  extra skill dirs.

## Pending manual checks

Real Anthropic/OpenAI accounts and subscription OAuth (including pasted
redirects from a phone). Also through `tailscale serve`: forwarded Host, phone
Origin, WebSocket upgrade, and PWA install.
