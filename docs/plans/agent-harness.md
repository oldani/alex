# Plan: Alex agent harness

Goal: a web UI with feature parity with pi (the coding agent TUI), built on
`@earendil-works/pi-durable`, `pi-ai`, `pi-env`, and `chord` (all 1.5.0 on npm,
marked experimental, so pin exact versions).

## Decisions

- **Conversations, not threads.** The UI, API, routes, and code use the
  durable term: a conversation. Rename existing code as each piece is rebuilt
  (`thread-view.tsx` → `conversation-view.tsx`, `/t/:id` → `/c/:id`, …).
- **Two SQLite databases.** `alex.sqlite` holds Alex's own data: projects,
  settings, and credentials. `durable.sqlite`
  holds every conversation, owned by one durable harness. Alex has no
  `settings.json` and no `auth.json`.
- **One durable database for all conversations,** not one per conversation
  or per project. Durable 1.5.0 has no way to delete a conversation, so
  deleting one hides it (see [Deleting conversations](#deleting-conversations)).
  All harness access goes through one backend module, so splitting storage
  later stays a change inside that module.
- **Conversations without a project** run in a scratch folder,
  `<ALEX_HOME>/scratch/<uuid>`. The folder is created before the
  conversation (it's the conversation's cwd), so it's named by a random
  UUID, and `alex.conversation.scratch` marks it.
- **Alex does not import pi credentials** (`~/.pi/agent/auth.json`) or pi
  settings. Alex reads no pi files except optional shared skill folders,
  which stay off by default (see Phase 4).
- **The mocks are not a reference.** `mock-store.ts`, `mock-file-system.ts`,
  and the `WorkspaceData` interface describe a prototype, not the target. Each
  phase designs its API from the real packages, builds the UI on it, and
  deletes the mock code it replaces in the same change. By the end of Phase 3
  no mock remains.

## What each package gives us

| Package      | We use it for                                                                                                                                                                                                                                                           |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pi-ai`      | `Models` collection, provider factories (`anthropicProvider`, `openaiProvider`, …), model catalog, the `CredentialStore` interface, `models.login()`/`logout()` with OAuth (Claude Pro/Max, ChatGPT, Copilot), `getAuth()` for status, and the faux provider for tests. |
| `pi-durable` | `Harness`: conversations, runs, tools (`CodingTools`: read/write/edit/bash), steer/follow-up inbox, abort, compaction, forks, usage, `watch()` views + `ConversationTranscript`, SQLite storage, crash recovery, hooks, extensions, codemode, tool search, subagents.   |
| `pi-env`     | `LocalExecutionEnv` (`NodeExecutionEnv` + fast gitignore-aware `listFiles` for `@` files), `RemoteExecutionEnv` over SSH (remote workspaces, later), `openTerminal`, `openProcess` (MCP servers).                                                                       |
| `chord`      | `Context`/cancellation (needed by every durable call), `chord/sqlite` (`openNodeSqliteDatabase`, `applySqliteMigrations`) for `alex.sqlite`, and `chord/delta` to apply watch ops in the browser. Optional later: a full Chord host + `chord/react` (`useWatch`).       |

Not covered by durable, so we port it from `packages/coding-agent/src/core`
(as durable extensions): context files (`AGENTS.md`/`CLAUDE.md`), skills,
prompt templates, slash commands, project trust, and the system prompt text.

## Architecture

```text
phone      ── https://<pc>.<tailnet>.ts.net ──▶ tailscale serve ─┐
PC browser ── http://localhost:3000 ─────────────────────────┤
                                                                  ▼
apps/backend (Fastify, one process, 127.0.0.1:3000)
  ├─ built web app (apps/web/dist), /api (commands), /api/socket (views)
  ├─ Models (pi-ai) + SqliteCredentialStore
  ├─ Harness (pi-durable) ── durable.sqlite
  │    registry: CodingTools, Alex extensions
  │    env: ({ cwd }) => LocalExecutionEnv
  │    settings: getters over the settings cache
  └─ Alex store ── alex.sqlite
<ALEX_HOME> (default ~/.alex, directory 0700)
  alex.sqlite      file 0600: projects, settings, credentials, meta
  durable.sqlite   file 0600: every conversation (durable's own schema)
  scratch/         one folder per conversation without a project
```

### Two databases, one owner per fact

- **`durable.sqlite`** is opened with `openNodeSqliteStorage()` and belongs
  to the durable package. Alex never queries its tables. It can be wiped or
  rolled back after a bad durable upgrade without touching projects,
  settings, or credentials.
- **`alex.sqlite`** is opened with chord's `openNodeSqliteDatabase()`. Its
  schema changes go through `applySqliteMigrations()`.

The two files can't share a transaction, so every fact lives in exactly one
of them and nothing is written to both as one step:

| Fact                                                           | Owner                                            |
| -------------------------------------------------------------- | ------------------------------------------------ |
| Transcript, runs, tasks, model, thinking, cwd, usage           | durable built-in documents                       |
| Conversation title, project id, scratch flag, settled, deleted | `alex.conversation` doc in durable (`defineDoc`) |
| Projects, settings, credentials                                | `alex.sqlite`                                    |
| Conversation list for the sidebar and search                   | in-memory index, rebuilt from durable at boot    |

The `alex.conversation` doc is written by `init` in the same commit that
creates the conversation, and its changes (rename, settle, delete) are
durable commits.

Tables in `alex.sqlite`:

- `projects`: id, name, path (realpath, unique), kind (`git` | `folder`),
  trusted, created_at, last_used_at.
- `settings`: key, JSON value. This replaces `settings.json`. An in-memory
  cache loads at boot and is updated on every write. The harness `settings`
  object reads it through getters, so changes apply live.
- `credentials`: provider_id, type, JSON credential, updated_at. This
  replaces `auth.json`.
- `meta`: internal key/value (the device id for OAuth logins). Never
  exposed over HTTP.

The conversation list is an in-memory index, not a table. At boot it's
built from durable (each conversation's `alex.conversation` and `pi.live`
docs), and `harness.observeCommits()` keeps it current. If boot gets slow or
search needs full-text indexing, add a cache table then.

A conversation keeps its project id after the project is removed from Alex.
It still runs in its stored cwd, and the UI shows it as "project removed".

### Deleting conversations

Durable keeps every conversation forever. "Delete" sets `deleted` in
`alex.conversation`, hides the conversation from the list, and aborts any
run. For a scratch conversation it also removes the scratch folder. A deleted
conversation can't be reopened. `durable.sqlite` keeps growing; if size or
real deletion starts to matter, move to one durable database per
conversation tree inside the harness module.

### Credentials in SQLite

`SqliteCredentialStore` implements pi-ai's `CredentialStore`:

- `read` and `list` are plain selects. `list` returns `{ providerId, type }`
  only, never secrets.
- `modify(providerId, fn)` is serialized per provider by an in-process promise
  chain, like pi-ai's `InMemoryCredentialStore`. It reads the row, awaits
  `fn` (an OAuth refresh can be a network call), then upserts the row. No
  SQLite transaction stays open across `fn`, so a slow refresh never blocks
  other `alex.sqlite` writes. One process owns the database, so the
  in-process lock is enough.
- `delete` removes the row.
- Secrets stay on the backend. The API returns only provider id, auth type,
  and `source`.
- Secrets are plaintext in a 0600 file, the same protection pi's `auth.json`
  has. Moving them to the OS keychain is optional later work (Phase 5).

Backups of `alex.sqlite` contain credentials. `durable.sqlite` never does,
so conversation exports and debugging can't leak them.

### Live state and commands

Live state goes over a WebSocket. On subscribe, the server sends
`watch.value`, then each later commit's `ops`. The browser applies them with
`chord/delta` and feeds `ConversationTranscript` for paging and reconnects
(`from`). Commands (send, stop, configure) are HTTP POSTs that carry a
`requestId`, so retries are idempotent.

### Conversation status

- `working`: `docs["pi.live"].run` is present.
- `waiting`: idle and not settled.
- `settled`: `alex.conversation.settled`.

### Security

Alex is a personal tool: one user, their PC, their phone over Tailscale.

- **No login.** Tailscale decides which devices can reach the PC. Alex has
  no accounts, tokens, or cookies.
- **Bind to `127.0.0.1`,** and reach it from the phone with
  `tailscale serve` (HTTPS with a real certificate, required for the PWA).
  Never bind to `0.0.0.0`, and don't use Tailscale Funnel.
- **Host and Origin checks** block websites open in the user's browser: a
  page could otherwise open a WebSocket to the backend, or use DNS
  rebinding, and drive an agent that runs shell commands. Allowed host
  names are `localhost`, `127.0.0.1`, `[::1]`, and `ALEX_ALLOWED_HOSTS` (the
  PC's `ts.net` name). Details in Phase 0.
- **Don't share the PC with other tailnet users** unless you'd trust them
  with a shell on it.

## Phases

Each phase has a detailed plan written for an agent to work from; see
[README.md](README.md) for the index and the rules every phase follows.

| Phase | Plan                                                   | Result                                                                                   |
| ----- | ------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| 0     | [Foundations](phase-0-foundations.md)                  | Both databases, the harness, auth, the socket protocol, and an end-to-end streaming test |
| 1     | [Providers](phase-1-providers.md)                      | API keys and OAuth for Anthropic and OpenAI, real model and thinking pickers             |
| 2     | [Projects](phase-2-projects.md)                        | Real folders and git info, pi-env environments, scratch folders                          |
| 3     | [Composer and conversations](phase-3-conversations.md) | The core agent loop in the UI; no mock code left                                         |
| 4     | [Context features](phase-4-context.md)                 | `@` files, images, AGENTS.md, skills, templates, slash commands, trust                   |
| 5     | [Parity and beyond](phase-5-parity.md)                 | Independent packages: compaction, forks, export, approvals, MCP, and more                |

Phases 1 and 2 can run in parallel after Phase 0.

## Parity checklist (pi TUI → Alex)

| pi feature                         | Source in Alex                         | Phase |
| ---------------------------------- | -------------------------------------- | ----- |
| Providers, API keys, `/login`      | pi-ai Models + SqliteCredentialStore   | 1     |
| Model and thinking switching       | `configure()`                          | 1, 3  |
| read/write/edit/bash               | durable `CodingTools`                  | 3     |
| Streaming, abort, steer, follow-up | durable inbox + `abort()`              | 3     |
| Sessions list and resume           | durable conversations + memory index   | 3     |
| `@` files, images                  | pi-env `listFiles`, Photon             | 4     |
| AGENTS.md, skills, templates       | ported extensions                      | 4     |
| Slash commands                     | composer + durable calls               | 4     |
| Compaction                         | durable                                | 5     |
| Tree, fork, export                 | `fork()`, entries                      | 5     |
| Extensions and packages            | durable registry (+ Chord plugins?)    | 5+    |
| Codemode, MCP                      | durable codemode, pi-env `openProcess` | 5     |

## Risks and open questions

- **Node version.** Durable and pi-env need Node `>=22.19.0`; the repo said
  `>=22.12.0` (Phase 0 updates it).
- **Experimental APIs.** Pin `1.5.0` and keep all durable calls in one backend
  module (`src/agent/`), so upgrades touch one place.
- **Porting effort.** Skills, context files, templates, and the system prompt
  live in coding-agent on `pi-agent-core`. Reuse its pure code; re-express the
  rest as durable extensions.
- **Durable database growth.** One file that never shrinks. Watch its size;
  the fallback is one database per conversation tree.
- **Transport choice.** A hand-rolled WebSocket + `chord/delta` (simpler,
  chosen) vs. a full Chord host. Revisit after Phase 3.
- **OAuth.** Callback servers run on the backend host. Check the Anthropic and
  OpenAI flows early in Phase 1. Respect provider terms for subscription use.
- **Multi-device / PWA.** One backend process owns the database; the PC
  browser and the phone are both views of it. When the PC sleeps, the phone
  shows "Can't reach Alex" and reconnects when it wakes.
- **Tailscale `Host` header.** Phase 0 checks what `tailscale serve`
  forwards, so the host allowlist matches.

## References

- Durable README + examples in `packages/durable/test/examples`: 13 chat, 15
  real model, 19 inbox, 20 late join, 24 compaction, 25 coding agent, 31
  transcript, 35/36 Chord store and views.
- pi-ai README: Auth, Credential Store, OAuth Providers;
  `src/auth/credential-store.ts` for the modify contract.
- pi-env README: `LocalExecutionEnv`, `listFiles`, `openTerminal`.
- coding-agent `src/core`: `resource-loader.ts`, `prompt-templates.ts`,
  system prompt, `project-trust.ts`.
