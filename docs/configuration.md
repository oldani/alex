# Configuration

Alex reads environment variables at startup. `apps/backend/.env` overrides
them, and `apps/backend/.env.example` shows example values. Run every command
from the repository root.

## Commands

| Command                          | Behavior                                                                 |
| -------------------------------- | ------------------------------------------------------------------------ |
| `npm run dev`                    | Starts Vite on `localhost:5173` and the backend (`node --watch`) on 3000 |
| `npm run build`                  | Type-checks and builds the web app and PWA                               |
| `npm start`                      | Runs the backend and serves the built web app                            |
| `npm run owner-link -- [origin]` | Creates a one-time link for `origin`, the public URL, or loopback        |
| `npm test`                       | Runs the backend and web tests                                           |
| `npm run typecheck`              | Type-checks all workspaces                                               |
| `npm run format`                 | Formats and lints with Biome                                             |
| `npm run format:check`           | Checks formatting and lint                                               |

One backend runs per `ALEX_HOME`. On macOS, the backend holds a lock socket in
`$TMPDIR` and removes it on exit. A hard kill leaves the socket behind, and the
next start fails with `... is a stale lock file`. If no Alex backend runs,
delete the file that the error names.

## Environment variables

| Variable                 | Default          | Meaning                                                                |
| ------------------------ | ---------------- | ---------------------------------------------------------------------- |
| `ALEX_HOME`              | `~/.alex`        | Private data directory                                                 |
| `HOST`                   | `127.0.0.1`      | Listen address. Alex refuses non-loopback addresses                    |
| `PORT`                   | `3000`           | Backend port. The proxy target in `apps/web/vite.config.ts` stays 3000 |
| `ALEX_PUBLIC_URL`        | Unset            | HTTPS origin for device links. Alex allows its host                    |
| `ALEX_ALLOWED_HOSTS`     | Unset            | More allowed hosts, comma-separated, with an optional port, no scheme  |
| `ALEX_WEB_DIST`          | `apps/web/dist`  | Built web app directory                                                |
| `ALEX_MODEL_CATALOG_URL` | `https://pi.dev` | Model catalog origin. `off` keeps the cached and bundled catalogs      |

Relative `ALEX_HOME` and `ALEX_WEB_DIST` values resolve from the backend's
working directory. Alex ignores provider variables such as `ANTHROPIC_API_KEY`,
and it ignores pi's credentials and settings.

## Files in `ALEX_HOME`

Directories have mode 0700. Databases and secrets have mode 0600.

| Path                                     | Contents                                               |
| ---------------------------------------- | ------------------------------------------------------ |
| `owner-key`                              | HMAC signing key                                       |
| `owner-revoked.json`                     | Revoked session IDs                                    |
| `devices.json`                           | Device labels and usage times                          |
| `owner-token.txt`                        | Newest startup invitation                              |
| `auth.json`                              | Plaintext provider API keys and OAuth tokens           |
| `model-catalog.json`                     | Fetched model catalogs, a cache Alex can refetch       |
| `server/store.sqlite`                    | Catalog, projects, settings, and provider state        |
| `server/search.sqlite`                   | Full-text index that Alex can rebuild                  |
| `workers/conversation/<id>/store.sqlite` | One conversation's Durable records and documents       |
| `scratch/<id>/`                          | Working directory for a conversation without a project |
| `cache/`                                 | Worker base and Node compile cache, rebuilt at startup |
| `logs/conversation-<id>.log`             | Worker output, rotated at 1 MiB with one previous file |

Worker folders that earlier versions wrote can also hold `snapshots.git/` and
`snapshot.index`. Alex no longer reads them.

Alex reads the keys in `auth.json` literally. It doesn't run `!commands` or
expand `$ENV` values. Alex reloads the file after an external edit. If the file
is invalid, Alex keeps the last good credentials and refuses writes until you
fix it.

## Resource locations

| Resource         | Sources, in order                                                                        |
| ---------------- | ---------------------------------------------------------------------------------------- |
| Skills           | Project `.agents/skills/` up to the Git root, `<ALEX_HOME>/skills/`, `~/.agents/skills/` |
| Prompt templates | Project `.agents/prompts/`, `<ALEX_HOME>/prompts/`                                       |
| Context files    | `<ALEX_HOME>/AGENTS.md` and context files from project ancestors                         |

When two skills or templates share a name, the earlier source wins. Scratch
conversations use only the global sources. Alex checks for changes at most
every two seconds.

## Owner sessions

An invitation works once and expires after ten minutes or at a restart. At most
32 invitations can be pending.

The session cookie is `alex_owner_<port>`. It is HttpOnly, SameSite=Lax, and
Path=/, and it is Secure for remote requests. It lasts 30 days, and a page load
renews a cookie older than a day. **Sign out all devices** rotates `owner-key`
and clears devices and invitations.
