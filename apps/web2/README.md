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

## Layout

- `src/components/ui/`: Reef's design-system layer, one styled wrapper per
  ui-sdk component. UI only: it imports nothing from `data/`, `state/`,
  `lib/chord/` or another component group.
- `src/components/<group>/`: app components that change together for one
  part of the screen.
- `src/data/`: the `AppData` seam, over Chord or over fixtures.
- `src/state/`: screen state and the memos derived from it.
- `src/lib/chord/`: the connection and the Chord primitives.

Nothing is persisted in the browser. The only exception is a
`sessionStorage` flag that keeps the contract-mismatch reload from looping.

## Not yet

These need backend work first, so nothing for them is built:

- `+/−` line counts on changes
- ahead/behind, with push and pull
- voice mode (dictation over `/voice`)
