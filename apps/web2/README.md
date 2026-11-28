# web2

A second Alex interface, built in Solid 2 with ui-sdk and Pierre, styled to
[`DESIGN.md`](../../DESIGN.md) (Reef). It is growing toward feature parity
with `apps/web`. Alex keeps serving `apps/web`; web2 runs on its own server
and talks to the same backend over Chord.

Read [`AGENTS.md`](AGENTS.md) (the Solid 2 primer) before you change code.

## Commands

Run them from the repository root:

| Command                               | What it does                                       |
| ------------------------------------- | -------------------------------------------------- |
| `npm run web2 -- dev`                 | Dev server on `http://127.0.0.1:3001`              |
| `npm run web2 -- dev --mode fixtures` | The same, against fixture data, with no backend    |
| `npm run web2 -- build`               | Type-checks and builds `dist/client`               |
| `npm run web2 -- preview`             | Serves the build on port 3001, with the same proxy |
| `npm run web2:check`                  | Type-check, tests and build                        |

`npm run build`, `npm run typecheck` and `npm test` at the root leave web2
out, so a web2 problem never blocks an Alex update.

## Run against your backend

Alex keeps serving `apps/web`. web2 runs its own server on loopback and
proxies the backend's endpoints, so the browser sees one origin:

1. Start Alex as usual (`npm start`), on `http://127.0.0.1:3000` by default.
   Set `ALEX_BACKEND_URL` when it runs elsewhere.
2. Run `npm run web2 -- dev` (or `npm run web2 -- build && npm run web2 --
   preview`). Both listen on `127.0.0.1:3001` only: the proxy speaks for the
   owner, so it never listens on another interface.
3. Sign in with `npm run owner-link -- http://127.0.0.1:3001`. The link opens
   `/owner#…` on web2's origin and the proxy forwards it. The owner cookie is
   scoped to the host, so it works on web2's port too.

The proxy sends `/chord` (a WebSocket), `/owner` and `/signin` to the
backend. It rewrites `Origin` to the backend's own, on requests and on
socket upgrades, because the backend refuses requests from other origins,
and it adds no `X-Forwarded-*` headers, which the backend refuses on
loopback unless a relay vouches for them.

`npm run web2 -- dev --mode fixtures` runs with no backend, on the
prototype's data.

## Layout

- `src/components/ui/`: Reef's design-system layer, one styled wrapper per
  ui-sdk component. UI only: it imports nothing from `data/`, `state/`,
  `lib/chord/` or another component group.
- `src/components/<group>/`: app components that change together for one
  part of the screen.
- `src/data/`: the `AppData` seam, over Chord or over fixtures.
- `src/state/`: screen state and the memos derived from it.
- `src/lib/chord/`: the connection and the Chord primitives.

Rules that are easy to break:

- Files and changes reads one folder, named by an explicit target: the
  selected project's checkout on `/` (`ProjectFiles`), and the conversation's
  own folder on `/c/:id` (`ConversationFiles`), which may be a worktree. Never
  show or write the project's checkout in a conversation's place. Holding
  `ConversationFiles` wakes the conversation's worker, like opening it does.
- A new conversation's submission (its text, project, worktree and IDs) stays
  apart from the editable draft. A refused one comes back ahead of anything
  typed since; one that got no answer keeps its IDs, so sending it again
  answers the same conversation.
- Screen state changes through named operations on `AppState` (`layout`,
  `dialogs`, `panel`, `sections`, `draft`); there is no shared raw setter.

Nothing is persisted in the browser. The only exception is a
`sessionStorage` flag that keeps the contract-mismatch reload from looping.

## Not yet

These need backend work first, so nothing for them is built:

- `+/−` line counts on changes
- ahead/behind, with push and pull
- voice mode (dictation over `/voice`)
