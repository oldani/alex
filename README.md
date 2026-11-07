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
- The prototype still uses mock workspace data. The live API/socket foundations
  are available for subsequent phases; no model providers or tools are enabled.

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

Alex creates `ALEX_HOME` with mode 0700 and `alex.sqlite` (settings/meta)
and `durable.sqlite` (conversations) with mode 0600. Existing readable
directories produce a warning; fix them with `chmod 700 <directory>`.
Back up both databases. Only one Alex process should own a home at a time.
Alex does not read pi settings or credentials.

The web dev server proxies HTTP and WebSocket `/api` requests to port 3000.
Visit `http://localhost:5173/api/health` to check it. If you change the backend
port, update the Vite proxy too.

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

Phase 0 exposes `GET /api/health` and `/api/socket` subscriptions, not
conversation command routes. API errors use
`{ "error": { "code": "...", "message": "..." } }`.
The example POST therefore returns a JSON 404, rather than an Origin rejection.

**Manual verification pending:** confirm the forwarded Host and phone Origin
in browser/network diagnostics, open a WebSocket through Serve, and install the
PWA. See [Phase 0 notes](docs/plans/phase-0-foundations.md#notes).
The prototype keeps using its mock. The lazy socket and its reconnect banner
activate only when a live subscription is made.

## shadcn/ui

The web app uses Base UI with the Lyra preset, Mist colors, semantic CSS variables, a local
Inter font, the `@/` source alias, and the shadcn sidebar, chat, composer, and overlay components.

The main app is the agent workspace. See [the web README](apps/web/README.md)
for shortcuts, PWA installation, and the mock data boundary.

Add more components from the web workspace:

```sh
cd apps/web
npx shadcn@latest add input dialog
```
