# Alex

Alex is a coding agent harness built on top of pi durable.

## Requirements

Node.js >=22.19.0 and npm 11.

## Getting started

```sh
npm ci
npm run dev
```

- Web: http://localhost:5173
- Backend health: http://127.0.0.1:3000/api/health
- Projects, providers, conversations, streaming answers, and coding tools use the
  live backend. File mentions, sending attachments, and other context features
  arrive in Phase 4.

## Structure

```text
apps/
  backend/  Fastify API, TypeScript, tsx watch
  web/      Vite, React, TypeScript, Tailwind CSS v4, shadcn/ui
packages/
  protocol/ Shared API and socket types (no runtime code)
```

Both apps and the protocol workspace inherit strict compiler settings from
`tsconfig.base.json`.

## Commands

| Command                        | Purpose                                            |
| ------------------------------ | -------------------------------------------------- |
| `npm run dev`                  | Run both apps with watch mode                      |
| `npm run build`                | Build both apps into their own `dist/` directories |
| `npm run typecheck`            | Type-check all workspaces                          |
| `npm run format`               | Format and apply safe lint fixes with Biome        |
| `npm run format:check`         | Check formatting and lint without changing files   |
| `npm test`                     | Run backend integration tests and web logic tests  |
| `npm start`                    | Serve the built web app and API on one port        |
| `npm run start:backend`        | Alias for starting the compiled backend            |
| `npm run preview -w @alex/web` | Preview the built web app locally                  |

Run an app independently with `npm run dev -w @alex/backend` or
`npm run dev -w @alex/web`.

## Formatting and linting

Biome is configured in `biome.json` for TypeScript/TSX, JavaScript, JSON, CSS
(including Tailwind directives), and Markdown, with its recommended lint rules.
Run `npm run format` after changes, then `npm run format:check` before
committing. Build output, dependencies, Git-ignored files, and dependency
lockfiles are excluded. So are the vendored shadcn components
(`apps/web/src/components/ui/`), which stay as `shadcn add` writes them, and
`apps/web/index.html`, because Biome's HTML formatter is still experimental.
Import organization is not enabled.

## Backend configuration

Defaults are `HOST=127.0.0.1` and `PORT=3000`. To override them, copy
`apps/backend/.env.example` to `apps/backend/.env` and edit it.
The dev and production commands load that file automatically.

| Variable             | Default         | Purpose                                                         |
| -------------------- | --------------- | --------------------------------------------------------------- |
| `ALEX_HOME`          | `~/.alex`       | Private local data directory                                    |
| `HOST`               | `127.0.0.1`     | Backend bind address; keep loopback                             |
| `PORT`               | `3000`          | Backend port                                                    |
| `ALEX_ALLOWED_HOSTS` | (none)          | Additional comma-separated host names, without schemes or ports |
| `ALEX_WEB_DIST`      | `apps/web/dist` | Built web app directory                                         |

Alex creates `ALEX_HOME` with mode 0700 and `alex.sqlite` (projects/settings/meta/credentials)
and `durable.sqlite` (conversations) with mode 0600. Existing readable
directories produce a warning; fix them with `chmod 700 <directory>`.
Back up both databases. `alex.sqlite` contains plaintext API keys and OAuth
credentials: protect its backups like passwords. Only one Alex process should
own a home at a time.
Alex does not read pi settings or credentials.

The web dev server proxies HTTP and WebSocket `/api` requests to port 3000.
Visit `http://localhost:5173/api/health` to check it. If you change the backend
port, update the Vite proxy too.

## Connect a provider

Open **Settings → Providers**, then connect Anthropic or OpenAI:

- Enter an API key and choose **Save key**. Alex checks it with a small model
  request before saving; this request may incur a small charge.
- Or sign in with Claude Pro/Max or your ChatGPT subscription. Open the sign-in
  page and complete the provider's flow. Respect your provider's subscription terms.
- On your phone, the final localhost redirect may fail because it points at the
  phone, not your PC. Copy the code or the final page address and paste it into
  Alex's sign-in dialog. Anthropic also offers a copy-code login option.
- Use **Log out** or **Remove key** to remove the saved credential. Saving a key
  replaces a saved subscription sign-in after confirmation.

Credentials survive restarts in `alex.sqlite`. OAuth refreshes automatically on
the next authenticated request. One sign-in runs per provider; starting another
cancels the previous attempt. Close the sign-in dialog to cancel.

Environment keys still work: set `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` in
`apps/backend/.env` or the backend's environment. A saved credential takes
precedence; removing it reveals any environment key. Alex cannot remove an
environment variable. Provider status and model lists update in every open tab.

**Settings → General** saves the default model and thinking level. The composer
lists authenticated models and each model's supported thinking levels. If your
default is unavailable, it uses the first available model and tells you. With
no connected provider, connect one before composing. Model and thinking changes
inside a conversation apply from the next model request.

## Local projects

Use **Add project** (⌘⇧N) to browse real folders on the backend computer,
including plain folders and subfolders of git repositories. Paths are canonical,
absolute paths; the backend supplies the `~` display prefix. Enter opens a folder,
Tab completes it, Backspace at a slash goes up, and ⌘Enter adds the current
folder. Type a dot to show hidden folders. Duplicate paths, including symlink
aliases, offer **Select existing project**.

The project picker includes rename and remove actions. Removing a project only
deletes its database row, never its folder or conversation history. Missing
folders are disabled with **Folder not found**. Projects persist across restarts
and update across tabs through the `projects` socket topic.

Before the first message, the composer shows the current git branch (or detached
HEAD) and a dot for uncommitted changes, refreshed on focus. This is read-only;
switch branches in your terminal. Checkout and worktrees are not implemented.

Agent execution uses a cheap per-call pi-env `LocalExecutionEnv`, sharing one
lazy daemon connection. If the daemon cannot start, Alex warns and falls back
to `NodeExecutionEnv` without `listFiles`. Git commands run through the host
environment with a five-second timeout and prompts/optional locks disabled.
Folder browsing and scratch lifecycle operations are explicitly host-only Node
filesystem code. The directory API can browse any readable directory; it returns
directory names and metadata only, not file contents.

Scratch helpers create private 0700 folders under `<ALEX_HOME>/scratch/<uuid>`
and sweep unreferenced crash leftovers older than an hour at startup, after
loading durable cwd references. Conversations without a project use these folders.

## Conversations and coding tools

The first message creates a durable conversation in the selected project, or a
private scratch folder. Alex runs real read/write/edit/bash tools, streams
Markdown and tool output, and keeps history across browser and backend restarts.
Closing the browser does not stop the agent; restarting the backend resumes
unfinished runs.

Enter sends when idle and steers while working. Alt+Enter queues a follow-up;
Shift+Enter inserts a newline. Queued messages can be withdrawn. Esc in the
composer or Stop aborts the run. Failed runs explain why they stopped and offer
Continue when appropriate.

Click the title to rename it. The first completed run generates a short title,
with the cheapest model of the conversation's provider, unless you have renamed
it yourself. Settle/reopen idle conversations; Delete
requires confirmation, stops the run, and removes its scratch folder. Project
folders are never deleted. Deleted history remains hidden in durable storage.

The sidebar, palette, and shortcuts use real conversations. Routes are
`/c/<conversationId>`. History starts with the
newest page; scroll up to load earlier messages. Unsent drafts are kept per
conversation in browser session storage. The footer shows context, tokens, and
cost. Thinking starts collapsed (toggle with ⌘⇧H, saved in settings); tool output
collapses after completion (toggle all with ⌘O). See the
[web README](apps/web/README.md) for the complete shortcuts.

The conversation API includes create/list/metadata, message admission and
withdrawal, abort, continue, configuration/rename/settle, deletion, and entry
paging under `/api/conversations`. Creation and message retries reuse a request
ID; persisted IDs also deduplicate after restart. The `conversations` and
`conversation` socket topics publish the list and windowed live transcript.
Tests use a faux provider and include a SIGKILL/restart recovery check.

## Context: files, skills, templates, and commands

Type `@` in the composer to reference a file or folder. Suggestions come from
the backend (gitignore-aware, `node_modules` and `.git` skipped, up to 50,000
entries, cached for 10 s). As in pi, a query with a folder searches below it:
`@src/`, `@../other-repo/`, `@~/notes/`, or `@/abs/path/`. Choosing a folder
keeps completing inside it; paths with spaces are quoted (`@"my file.ts"`).
References stay text in the message, and the model reads them with its tools.

Alex loads these resources when each request starts (checked again at most
every 2 s, so edits apply to the next request). It never reads `~/.pi`.

| Resource         | Global                                     | Project                                                     |
| ---------------- | ------------------------------------------ | ----------------------------------------------------------- |
| Context files    | `<ALEX_HOME>/AGENTS.md`                    | `AGENTS.md`/`CLAUDE.md` in the cwd and every ancestor       |
| Skills           | `<ALEX_HOME>/skills/`, `~/.agents/skills/` | `.agents/skills/` in the cwd and ancestors, to the git root |
| Prompt templates | `<ALEX_HOME>/prompts/`                     | `.agents/prompts/` in the cwd                               |

Context files follow pi: in each folder the first of `AGENTS.override.md`,
`AGENTS.md`, `AGENTS.MD`, `CLAUDE.md`, `CLAUDE.MD` wins, the outermost folder
comes first, and a file reached twice (through a symlink) loads once. Skills
follow the [Agent Skills](https://agentskills.io/specification) format; on a
name collision the project skill wins. Scratch conversations get global
resources only. Like pi's startup header, the top of each conversation (and
the new-conversation page) lists what loaded and why something didn't.

Type `/` at the start of a message for commands: `/model [name]`,
`/thinking [level]`, `/settle`, `/rename <title>`, `/skill:<name> [args]`, and
`/<template> [args]`. The first four run in the browser. Everything else is
sent as a message: the backend expands templates and skills when it admits the
message (the transcript shows the expanded text, as in pi), and unknown
commands are sent as typed.

API: `GET /api/conversations/:id/files?q=&limit=` and
`GET /api/projects/:id/files?q=&limit=` search files;
and `GET /api/resources?projectId=|conversationId=` lists resources.

## Production and your phone

```sh
npm run build && npm start
```

The backend serves both the built web app and API at http://127.0.0.1:3000.
`npm start` never builds. If the web build is missing, only the API is served.

Use Tailscale Serve for private HTTPS access from your phone:

1. Add your PC's tailnet name to `apps/backend/.env`:
   `ALEX_ALLOWED_HOSTS=<pc>.<tailnet>.ts.net`.
2. Start Alex with `npm run build && npm start`.
3. Run `tailscale serve --bg 3000`.
4. Open `https://<pc>.<tailnet>.ts.net` on your phone, connected to Tailscale.

The Serve syntax was checked against Tailscale 1.102.4; check
`tailscale serve --help` for your installed version. Do not use Funnel: it
makes the service public. Do not bind to `0.0.0.0`. Alex has no login;
only expose it to devices/users you trust with a shell on your PC.
HTTPS is required for PWA installation, service workers, and clipboard access;
a plain `http://100.x.y.z` address is unsupported.

Every request must have an allowed Host (localhost/loopback or the configured
names). WebSocket upgrades and non-GET/HEAD/OPTIONS requests must also have an
allowed Origin, even for command-line clients:

```sh
curl -H 'Origin: http://localhost:3000' -X POST http://127.0.0.1:3000/api/example
```

The API exposes health, provider connections and login commands, available models,
user settings, project CRUD/git/branches, `/api/fs/directories`, conversation
commands and entry pages, and `/api/socket` subscriptions. API errors use
`{ "error": { "code": "...", "message": "..." } }`.
The example POST therefore returns a JSON 404, rather than an Origin rejection.

**Manual verification pending:** confirm the forwarded Host and phone Origin
in browser/network diagnostics, open a WebSocket through Serve, and install the
PWA. See [Phase 0 notes](docs/plans/phase-0-foundations.md#notes).
Provider, project, and conversation subscriptions share one socket and reconnect
banner. Real-account and physical-phone verification remain manual checks.

## shadcn/ui

The web app uses Base UI with the Lyra preset, Mist colors, semantic CSS variables, a local
Inter font, the `@/` source alias, and the shadcn sidebar, chat, composer, and overlay components.

The main app is the agent workspace. See [the web README](apps/web/README.md)
for shortcuts, conversation behavior, and PWA installation.

Add more components from the web workspace:

```sh
cd apps/web
npx shadcn@latest add input dialog
```
