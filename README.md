# Alex

A web UI for a coding agent, built on pi durable. It runs on your PC, and you
can use it from your phone over Tailscale.

- [Architecture](docs/architecture.md) explains the design and conventions.
- [Roadmap](docs/roadmap.md) lists what's next.
- [Web README](apps/web/README.md) lists shortcuts and covers PWA install.

## Getting started

Requires Node.js >=22.19.0 and npm 11.

```sh
npm ci
npm run dev   # web on http://localhost:5173, API on 127.0.0.1:3000
```

Then open **Settings → Providers** and connect Anthropic or OpenAI with an API
key or a Claude Pro/Max or ChatGPT subscription. You can also set
`ANTHROPIC_API_KEY` or `OPENAI_API_KEY`; a saved credential takes precedence.
Respect your provider's subscription terms.

## Commands

| Command                | Purpose                                       |
| ---------------------- | --------------------------------------------- |
| `npm run dev`          | Run both apps in watch mode                   |
| `npm run build`        | Build both apps                               |
| `npm start`            | Serve the built web app and API on one port   |
| `npm test`             | Backend integration tests and web logic tests |
| `npm run typecheck`    | Type-check all workspaces                     |
| `npm run format`       | Format and lint with Biome                    |
| `npm run format:check` | Check formatting and lint                     |

```text
apps/backend/       Fastify API
apps/web/           Vite, React, Tailwind v4, shadcn/ui
packages/protocol/  Shared wire types (types only)
```

## Configuration

Copy `apps/backend/.env.example` to `apps/backend/.env` to override:

| Variable             | Default         | Purpose                           |
| -------------------- | --------------- | --------------------------------- |
| `ALEX_HOME`          | `~/.alex`       | Data directory                    |
| `HOST`               | `127.0.0.1`     | Bind address (keep loopback)      |
| `PORT`               | `3000`          | Port (also update the Vite proxy) |
| `ALEX_ALLOWED_HOSTS` | (none)          | Extra host names, comma-separated |
| `ALEX_WEB_DIST`      | `apps/web/dist` | Built web app directory           |

`ALEX_HOME` holds `alex.sqlite` (projects, settings, credentials) and
`durable.sqlite` (conversations). `alex.sqlite` contains plaintext API keys and
OAuth tokens, so protect its backups like passwords. Only one Alex process should
use a given home at a time. Alex never reads `~/.pi`.

## Features

- **Projects:** add any folder (⌘⇧N). Before your first message, the composer
  shows the git branch and whether there are uncommitted changes. Conversations
  without a project run in a private scratch folder.
- **Conversations:** real read/write/edit/bash tools, streaming, and history that
  survives restarts. Closing the browser doesn't stop the agent.
  - The agent can also run `codemode` scripts (sandboxed JavaScript that calls
    those tools). A script resumes after a restart without rerunning finished
    calls. Compact previews keep recent calls and failure counts visible; expand
    a script for full details.
  - Enter sends (and steers while the agent works). Alt+Enter queues a
    follow-up. Esc stops.
  - Titles are generated automatically.
  - You can settle, reopen, and delete conversations.
- **Context:** `@` references files. `/` runs commands (`/model`, `/thinking`,
  `/settle`, `/rename`), skills (`/skill:<name>`), and prompt templates.
  Resources load from:

  | Resource         | Global                                     | Project                                    |
  | ---------------- | ------------------------------------------ | ------------------------------------------ |
  | Context files    | `<ALEX_HOME>/AGENTS.md`                    | `AGENTS.md`/`CLAUDE.md` in cwd + ancestors |
  | Skills           | `<ALEX_HOME>/skills/`, `~/.agents/skills/` | `.agents/skills/` up to the git root       |
  | Prompt templates | `<ALEX_HOME>/prompts/`                     | `.agents/prompts/`                         |

## Use it from your phone

1. Set `ALEX_ALLOWED_HOSTS=<pc>.<tailnet>.ts.net` in `apps/backend/.env`.
2. Run `npm run build && npm start`.
3. Run `tailscale serve --bg 3000`.
4. Open `https://<pc>.<tailnet>.ts.net` on a phone that's on your tailnet.

Alex has no login. Only expose it to devices you'd trust with a shell on your
PC. Never use Funnel or bind to `0.0.0.0`.

Requests need an allowed `Host`. POSTs and WebSockets also need an allowed
`Origin`, even from curl (`-H 'Origin: http://localhost:3000'`).

## shadcn/ui

The web app uses Base UI with the Lyra preset and Mist colors. Add components
with `cd apps/web && npx shadcn@latest add <name>`. Don't reformat
`src/components/ui/`.
