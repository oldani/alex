# Phase 7: browser end-to-end tests

Depends on: phase 4. Tests 6 and 7 wait for phases 5 and 6.

## Goal

Run a few browser tests, each covering a path no other test covers, against the real
server, real workers, and the built web app. Backend tests already cover contracts,
workers, and sign-in in-process. These tests cover what only a browser shows:
rendering, reconnects, and the phone layout.

## Setup

- Playwright (`@playwright/test`), Chromium only, in `apps/web/e2e/`, and a root script
  `npm run test:e2e`. Not part of `npm test`, so the four checks stay fast. Run it
  before releases and in CI when it's set up.
- A global setup:
  1. Builds the web app.
  2. Starts the server on a free port with a temporary `ALEX_HOME`, `ALEX_FAKE=1` (the
     faux provider registered as a provider: add this test hook in phase 7 if earlier
     phases didn't), and `idleMs` 2 s.
  3. Reads the printed owner link.
- Every test signs in by opening the owner link (a helper), then starts from `/`.
- Faux responses are scripted per test through a test-only route
  (`POST /_alex/test/faux`, mounted only when `ALEX_FAKE=1`): a queue of responses,
  each with text chunks and a delay per chunk.
- Selectors: roles and labels, never CSS classes.

## Tests

| #   | Name                 | Steps                                                                                                                                                                                                                      | Proves                                                                     |
| --- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| 1   | First message        | Choose No project, send, see streamed text, reload the page, see the history and the title in the sidebar                                                                                                                  | create, worker start, view, entries paging, catalog, title job             |
| 2   | Connection loss      | Script a slow stream; send; mid-stream block `/chord` (`context.setOffline(true)` 3 s); send a second message while offline; go online                                                                                     | stream resumes, outbox sends the queued message once, no duplicate entries |
| 3   | Worker crash         | Send; while it streams, kill the worker's pid (from a test route that lists `workers.state`); see the error then the resumed answer; crash 6 times quickly; see Retry; click it                                            | crash restart, resume, crash limit, Retry                                  |
| 4   | Phone layout         | Viewport 390×844 with touch: open the sidebar drawer, create two conversations, switch between them, use the composer, open Settings → Devices                                                                             | mobile layout, drawer, navigation, composer on a phone viewport            |
| 5   | Add a device         | In context A open Settings → Devices → Add a device; read the URL from the QR's copy button; open it in context B; B is signed in; sign B out from A; B's page shows the sign-in page                                      | owner link, device session, revocation closing a live link                 |
| 6   | Search (after 5)     | Two conversations with distinct words; stop their workers (idle); search a word; open the hit; the entry is in view                                                                                                        | FTS without workers, jump to entry                                         |
| 7   | Hot reload (after 6) | Copy the plugins to a temporary root (the server takes `ALEX_PLUGINS_ROOT` in test mode); start a slow stream; change the `titles` plugin's prompt; Apply in Developer; the stream finishes; the next title is the new one | reload during a run, Developer UI                                          |

Each test checks only its own path. For example, test 2 doesn't check titles, and
test 4 doesn't check streaming details.

## Rules

- No sleeps: wait on visible text, roles, or test routes.
- Each test uses its own conversations and doesn't depend on order. One server for
  the suite, with a fresh home per run.
- A failing test saves a trace (`trace: "retain-on-failure"`).
- Test-only routes exist only with `ALEX_FAKE=1` and are tested to be absent
  otherwise (a backend test).

## Acceptance

- `npm run test:e2e` passes locally three times in a row (no flakes).
- The README documents how to run it.

## Commits

1. `test(e2e): Playwright harness with faux provider and owner sign-in`.
2. One commit per test, or tests 1–5 together. Tests 6 and 7 come with or after
   their phases.
