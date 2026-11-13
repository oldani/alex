# Configuration

Run commands from the repository root. Alex reads environment variables at
startup, with local overrides in `apps/backend/.env`.
`apps/backend/.env.example` shows example values.

## Commands

| Command                          | Behavior                                                                 |
| -------------------------------- | ------------------------------------------------------------------------ |
| `npm run dev`                    | Starts Vite on `localhost:5173` and the backend (`node --watch`) on 3000 |
| `npm run build`                  | Type-checks and builds the web app and PWA                               |
| `npm start`                      | Runs the backend and serves the built web app                            |
| `npm run owner-link -- [origin]` | Creates a one-time link for `origin`, the public URL, or loopback        |
| `npm test`                       | Runs backend and web tests                                               |
| `npm run typecheck`              | Type-checks all workspaces                                               |
| `npm run format`                 | Formats and lints with Biome                                             |
| `npm run format:check`           | Checks formatting and lint                                               |

One backend runs per `ALEX_HOME`. On macOS it holds a lock socket in `$TMPDIR`
and removes it on exit. A hard kill (SIGKILL, crash) leaves it behind, and the
next start fails with `... is a stale lock file`. When no Alex backend runs,
delete the file the error names.

## Environment variables

| Variable             | Default         | Meaning                                                            |
| -------------------- | --------------- | ------------------------------------------------------------------ |
| `ALEX_HOME`          | `~/.alex`       | Private data directory                                             |
| `HOST`               | `127.0.0.1`     | Listen address. Alex refuses non-loopback addresses                |
| `PORT`               | `3000`          | Backend port. The Vite proxy in `apps/web/vite.config.ts` is fixed |
| `ALEX_PUBLIC_URL`    | Unset           | HTTPS origin for device links. Its host is allowed                 |
| `ALEX_ALLOWED_HOSTS` | Unset           | More allowed hosts, comma-separated, optional port, no scheme      |
| `ALEX_WEB_DIST`      | `apps/web/dist` | Built web app directory                                            |

Relative `ALEX_HOME` and `ALEX_WEB_DIST` values resolve from the backend
process's working directory. Alex ignores provider environment variables such
as `ANTHROPIC_API_KEY`, and pi's credentials and settings. Connect providers in
**Settings → Providers**.

## Files in `ALEX_HOME`

Directories have mode 0700. Databases and secrets have mode 0600. One server
can use a home at a time.

| Path                                       | Contents                                                        |
| ------------------------------------------ | --------------------------------------------------------------- |
| `owner-key`                                | HMAC signing key                                                |
| `owner-revoked.json`                       | Revoked session IDs                                             |
| `devices.json`                             | Device labels and usage times                                   |
| `owner-token.txt`                          | Newest startup invitation                                       |
| `auth.json`                                | Plaintext provider API keys and OAuth tokens                    |
| `server/store.sqlite`                      | Catalog, projects, settings, and provider state                 |
| `server/search.sqlite`                     | Full-text index. Rebuildable, not conversation storage          |
| `workers/conversation/<id>/store.sqlite`   | One conversation's Durable records and documents                |
| `snapshots/<repository-key>/`              | External git trees and refs; shared across repository worktrees |
| `workers/conversation/<id>/snapshot.index` | Private git index for snapshots                                 |
| `scratch/<id>/`                            | Working directory for a conversation without a project          |
| `cache/`                                   | Worker base and Node compile cache, rebuilt at startup          |
| `logs/conversation-<id>.log`               | Worker output, rotated at 1 MiB with one previous file          |

Alex reads API keys in `auth.json` literally. It does not run `!commands` or
expand `$ENV` values. Alex reloads the file after external edits. An invalid file
keeps the last good credentials and blocks writes until you fix it.

## Resource locations

| Resource         | Sources                                                                                  |
| ---------------- | ---------------------------------------------------------------------------------------- |
| Skills           | Project `.agents/skills/` up to the Git root, `<ALEX_HOME>/skills/`, `~/.agents/skills/` |
| Prompt templates | Project `.agents/prompts/`, `<ALEX_HOME>/prompts/`                                       |
| Context files    | `<ALEX_HOME>/AGENTS.md` and context files from project ancestors                         |

For skills and templates with the same name, the earlier source wins.
Scratch conversations use only the global sources. Alex checks resources for
changes at most every two seconds.

The loaded-resources panel appears in the conversation, not below the new-chat
composer. Resource-backed `/` commands and `@` file mentions remain available
before the first message.

## Owner sessions

Invitations work once, expire after ten minutes, and do not survive a restart.
At most 32 can be pending.

The session cookie is `alex_owner_<port>`: HttpOnly, SameSite=Lax, Path=/, and
Secure for remote requests. It lasts 30 days, and app-page loads renew a cookie
older than a day. Signing out all devices rotates `owner-key` and clears devices
and invitations.
