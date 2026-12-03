# Configuration

Alex reads environment variables at startup. `apps/backend/.env` overrides
them, and `apps/backend/.env.example` shows example values. Run every command
from the repository root.

## Commands

| Command                          | Behavior                                                           |
| -------------------------------- | ------------------------------------------------------------------ |
| `npm run build`                  | Type-checks and builds the web app and PWA                         |
| `npm start`                      | Runs the backend under its supervisor and serves the built web app |
| `npm run owner-link -- [origin]` | Creates a one-time link for `origin`, the public URL, or loopback  |
| `npm test`                       | Runs the backend and web tests                                     |
| `npm run typecheck`              | Type-checks the app, backend, and web workspaces                   |
| `npm run web2 -- dev`            | Runs web2, the Solid interface, on `127.0.0.1:3001`                |
| `npm run web2:check`             | Type-checks, tests, and builds web2                                |
| `npm run lint`                   | Lints JS and TypeScript with Oxlint                                |
| `npm run format`                 | Applies safe lint fixes and formats with Oxfmt                     |
| `npm run format:check`           | Checks formatting and lint                                         |

`apps/web2` (`@alex/web2`) is an npm workspace, but `build`, `typecheck`, and
`test` leave it out, so a web2 problem never blocks an update or
`apply_changes`. Alex doesn't serve it: run it with `npm run web2 -- dev` and
check it with `npm run web2:check`. It proxies `/chord`, `/voice`, `/owner`
and `/signin` to `ALEX_BACKEND_URL` (default `http://127.0.0.1:3000`); see
`apps/web2/README.md`. The root configs cover its source and apply
Solid's v2 lint rules to it. Oxlint checks backend plugin import
boundaries and the React app's hooks and JSX accessibility. Oxfmt formats
CSS, JSON, and Markdown; Oxlint does not lint those formats. Both tools skip
vendored and generated sources.

One backend runs per `ALEX_HOME`. On macOS, the backend holds a lock socket in
`$TMPDIR` and removes it on exit. A hard kill leaves the socket behind, and the
next start fails with `... is a stale lock file`. If no Alex backend runs,
delete the file that the error names.

## Environment variables

| Variable             | Default         | Meaning                                                                                                                 |
| -------------------- | --------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `ALEX_HOME`          | `~/.alex`       | Private data directory                                                                                                  |
| `HOST`               | `127.0.0.1`     | Listen address. Alex refuses non-loopback addresses                                                                     |
| `PORT`               | `3000`          | Backend port                                                                                                            |
| `ALEX_PUBLIC_URL`    | Unset           | HTTPS origin for device links. Alex allows its host                                                                     |
| `ALEX_ALLOWED_HOSTS` | Unset           | More allowed hosts, comma-separated, with an optional port, no scheme                                                   |
| `ALEX_WEB_DIST`      | `apps/web/dist` | Built web app directory                                                                                                 |
| `ALEX_VOICE_HELPER`  | Unset           | Trusted helper command and arguments, run with shell `exec` (use `env NAME=value command` to add environment variables) |

Relative `ALEX_HOME` and `ALEX_WEB_DIST` values resolve from the backend's
working directory. Alex ignores provider variables such as `ANTHROPIC_API_KEY`,
and it ignores pi's credentials and settings.

## Files in `ALEX_HOME`

Directories have mode 0700. Databases and secrets have mode 0600.

| Path                                     | Contents                                                                             |
| ---------------------------------------- | ------------------------------------------------------------------------------------ |
| `owner-key`                              | HMAC signing key                                                                     |
| `owner-revoked.json`                     | Revoked session IDs                                                                  |
| `devices.json`                           | Device labels and usage times                                                        |
| `owner-token.txt`                        | Newest startup invitation                                                            |
| `auth.json`                              | Plaintext provider API keys and OAuth tokens                                         |
| `model-catalog.json`                     | Fetched model catalogs, a cache Alex can refetch                                     |
| `server/store.sqlite`                    | Catalog, projects, settings, provider state, and MCP servers with their OAuth tokens |
| `server/search.sqlite`                   | Full-text index that Alex can rebuild                                                |
| `workers/conversation/<id>/store.sqlite` | One conversation's Durable records and documents                                     |
| `scratch/<id>/`                          | Working directory for a conversation without a project                               |
| `worktrees/<id>/<repo name>/`            | A conversation's git worktree, kept until you remove it                              |
| `cache/`                                 | Worker base and Node compile cache, rebuilt at startup                               |
| `cache/voice/`                           | Current hands-free helper build and Swift scratch cache                              |
| `voice/models/`                          | FluidAudio model cache, downloaded when missing                                      |
| `logs/conversation-<id>.log`             | Worker output, rotated at 1 MiB with one previous file                               |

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
conversations use only the global sources. A conversation in a worktree under
`<ALEX_HOME>/worktrees` reads the context files in the worktree up to its
root, then those above the main repository's root, as if it worked in the
project folder. Alex checks for changes at most
every two seconds.

In web2, expand **Loaded** at the start of a conversation to see its context
file paths, skill commands and descriptions, and prompt commands with their
argument hints and descriptions when available.
