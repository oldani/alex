# Alex

Alex is a coding agent harness built on top of pi durable.

## Requirements

Node.js 22.12+ and npm 11.

## Getting started

```sh
npm ci
npm run dev
```

- Web: http://localhost:5173
- Backend: http://127.0.0.1:3000 (no routes yet; requests return 404)

## Structure

```text
apps/
  backend/  Fastify API, TypeScript, tsx watch
  web/      Vite, React, TypeScript, Tailwind CSS v4, shadcn/ui
```

Both apps inherit strict compiler settings from `tsconfig.base.json`.

## Commands

| Command                        | Purpose                                                             |
| ------------------------------ | ------------------------------------------------------------------- |
| `npm run dev`                  | Run both apps with watch mode                                       |
| `npm run build`                | Build both apps into their own `dist/` directories                  |
| `npm run typecheck`            | Type-check both apps                                                |
| `npm test`                     | Run backend tests using Fastify injection                           |
| `npm run start:backend`        | Run the compiled API after building                                 |
| `npm run preview -w @alex/web` | Preview the built web app locally                                   |
| `npm run e2e -w @alex/web`     | Run the Chromium/WebKit workspace tests at desktop and phone widths |

Run an app independently with `npm run dev -w @alex/backend` or
`npm run dev -w @alex/web`.

## Backend configuration

Defaults are `HOST=127.0.0.1` and `PORT=3000`. To override them, copy
`apps/backend/.env.example` to `apps/backend/.env` and edit it.
The dev and production commands load that file automatically.

The web dev server proxies `/api` requests to the backend, preserving the
path. No API routes or frontend API calls have been added. This proxy is
development-only; configure your deployment's reverse proxy when needed.

## shadcn/ui

The web app uses Base UI with the Lyra preset, Mist colors, semantic CSS variables, a local
Inter font, the `@/` source alias, and the shadcn sidebar, chat, composer, and overlay components.

The main app is the agent workspace. See [the web README](apps/web/README.md)
for shortcuts, PWA installation, the mock data boundary, and browser verification.
The original `apps/web/prototypes/agent/` remains available and is not imported by production.

Add more components from the web workspace:

```sh
cd apps/web
npx shadcn@latest add input dialog
```
