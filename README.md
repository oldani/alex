# Alex

A web UI for a coding agent, built on pi and Chord v2. It runs on your computer;
you can reach it from your phone through an HTTPS proxy such as Tailscale Serve.

**Migration in progress:** phase 3 is implemented. Conversations run in separate
worker processes and use Chord contracts, alongside owner sign-in, devices,
projects, settings, providers, and resources. There is no old-data migration.

- [Architecture](docs/architecture.md): design, security, conventions, and tests.
- [Migration](docs/chord-v2/README.md): phase specifications.
- [Roadmap](docs/roadmap.md): later product work.
- [Web README](apps/web/README.md): web client, devices, and PWA details.

## Getting started

Requires Node.js >=22.19.0 and npm 11.

```sh
npm ci
npm run dev
```

Open the printed **Dev** owner link at `http://localhost:5173/owner#…`. It signs
this browser in with a private cookie. Links work once and expire after ten minutes.
If you need a fresh one:

```sh
npm run owner-link -- http://localhost:5173
```

For production:

```sh
npm run build
npm start
```

Open the printed `http://127.0.0.1:3000/owner#…` link. On a headless machine, the
newest startup token is also in `<ALEX_HOME>/owner-token.txt`. Never share an owner
link or put its token in a URL query: anyone who claims it controls Alex.

In **Settings → Providers**, connect Anthropic or OpenAI using an API key or a
Claude Pro/Max or ChatGPT subscription. `ANTHROPIC_API_KEY` and `OPENAI_API_KEY`
also work; saved credentials take precedence. Respect your provider's terms.
Add a project folder, choose a model, and send a message. Without a project, Alex
uses a private scratch folder. Stop, continue, steer, queued follow-ups, rename,
and settle are available. A failed worker shows **Retry**.

## Commands

| Command                          | Purpose                                                |
| -------------------------------- | ------------------------------------------------------ |
| `npm run dev`                    | Vite on localhost:5173, source-run server on 3000      |
| `npm run build`                  | Type-check and build the web app and PWA               |
| `npm start`                      | Source-run Chord server serving the built web app      |
| `npm run owner-link -- [origin]` | Mint a one-time link (default: public URL or loopback) |
| `npm test`                       | Backend/plugin/credential tests and web logic tests    |
| `npm run typecheck`              | Type-check all workspaces                              |
| `npm run format`                 | Format and lint with Biome                             |
| `npm run format:check`           | Check formatting and lint                              |

```text
apps/backend/src/      Chord host, HTTP, owner access, shared plugin API
apps/backend/plugins/  chat, catalog/status, tools, resources, providers, settings, devices
apps/web/              Vite, React, Tailwind v4, shadcn/ui
packages/app/          @alex/app exports to the backend's versioned API
```

## Configuration and private data

Copy `apps/backend/.env.example` to `apps/backend/.env` to override:

| Variable             | Default         | Purpose                                                |
| -------------------- | --------------- | ------------------------------------------------------ |
| `ALEX_HOME`          | `~/.alex`       | Private data directory                                 |
| `HOST`               | `127.0.0.1`     | Listen address; non-loopback addresses are refused     |
| `PORT`               | `3000`          | Server port; also update the Vite proxy if changed     |
| `ALEX_PUBLIC_URL`    | (none)          | HTTPS origin used for phone/device links               |
| `ALEX_ALLOWED_HOSTS` | (none)          | Additional exact hosts, comma-separated, optional port |
| `ALEX_WEB_DIST`      | `apps/web/dist` | Built web app directory                                |

Only one server may use a home at a time. The home and its directories are 0700;
secret files and the store are 0600. The server creates `server/store.sqlite`,
`auth.json`, `owner-key`, `owner-revoked.json`, and `devices.json`, not `alex.sqlite`.
Each conversation stores Durable records in
`workers/conversation/<UUIDv7>/store.sqlite`, under owner `alex.durable`. Idle
workers stop after five minutes; active tasks keep them alive. A crashed worker
restarts up to five times per minute, then waits for Retry. Worker output is kept
in private `logs/conversation-<id>.log` files, rotated at 1 MiB. Deleting a
conversation removes its worker data and scratch folder, never the project.
`server/search.sqlite` is a derived full-text index of user and assistant text,
fed by workers; delete it or use Settings → General → Rebuild search index to
recreate it.
Old database files are left untouched and are not imported. Alex never reads pi's
credentials or settings.

`auth.json` contains plaintext API keys and OAuth tokens. Protect it, the owner
key, and backups like passwords. API-key strings are literal: Alex never executes
`!commands` or expands `$ENV` values from this file. External edits are reloaded;
invalid edits retain the last good credentials and show an error in Providers.

Global resources still come from `<ALEX_HOME>/AGENTS.md`, `skills/`, and `prompts/`,
plus `~/.agents/skills/`. Project `.agents/skills/` and `.agents/prompts/` take
precedence. Context files are loaded from project ancestors. Draft resources and
file completion work before a conversation is created.

## Add a phone or another browser

Network access is configured **outside Alex**. Any HTTPS proxy forwarding to
loopback works; Tailscale Serve is one example:

1. Set `ALEX_PUBLIC_URL=https://<pc>.<tailnet>.ts.net` in `apps/backend/.env`.
   Its host is allowed automatically. Use `ALEX_ALLOWED_HOSTS` for other aliases.
2. Run `npm run build && npm start`.
3. Run `tailscale serve --bg 3000`.
4. Open the printed HTTPS owner link on a phone on your tailnet, or open
   **Settings → Devices → Create sign-in link** on a signed-in browser and scan
   its QR code. Links expire after ten minutes and work once.

Without `ALEX_PUBLIC_URL`, device links use the current origin and the Devices
screen warns that a local link cannot reach a phone. You can also mint an explicit
link with `npm run owner-link -- https://<pc>.<tailnet>.ts.net`.

**Settings → Devices** lists browsers with labels and last-used times. Rename or
sign out a device there; its live connection closes immediately. **Sign out all
devices** requires confirmation, rotates the signing key, and includes this browser.
Generate a new link on the computer to sign in again.

Owner authentication does not make this a multi-user sandbox. Never use Funnel,
bind to `0.0.0.0`, or give access to someone you would not trust with a shell on your
computer. Chord checks Host, Origin, and browser Fetch Metadata; it also applies
CSP and other baseline headers. Use an HTTPS origin and keep the proxy's external
Host intact.

## shadcn/ui

The web app uses Base UI with the Lyra preset and Mist colors. Add components with
`cd apps/web && npx shadcn@latest add <name>`. Do not reformat `src/components/ui/`.
