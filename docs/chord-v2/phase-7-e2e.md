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

## Deferred from phase 4

The phase 4 review left two improvements for this phase. Do them in this order,
because the first protects the second.

1. **Hook tests over real contracts.** Phase 4's web tests check only pure
   functions: `outbox.ts`, `conversation-start.ts`, `reconcile.ts`,
   `draft-sync.ts`, and `useOptimisticCall`. Nothing tests how the hooks that
   connect them behave: `useOutbox`, `useServerDraft`, `useConversationStarts`,
   and `useScrollAnchor` (effect dependencies, connect and disconnect timing, the
   500 ms draft debounce, and restoring the scroll anchor in paged history; the
   last one has no test at all). Mount these hooks in happy-dom against a Chord
   client on a memory link to a server with faux-model workers. That needs the
   backend's `workerFixture` (`apps/backend/src/testing/workers.ts`) exported in
   a form Vitest can import. The cases to cover:
   - an unresolved send while answers stream in;
   - a send whose answer is lost, then retried after reconnecting;
   - a draft typed on one client showing on another;
   - a newer draft revision with repeated text being adopted;
   - restoring an anchor that needs earlier pages loaded.
2. **One delivery coordinator per conversation.** Today `ConversationStarts`
   (`conversation-start.ts`, `use-conversation-starts.ts`) creates a
   conversation, and the per-conversation `Outbox` sends later messages. Each has
   its own copy of the retry and give-up logic (about 60 lines), and ordering is
   split between them: a message sent while the create is still running waits in
   the outbox until `Chat` is live. Merge them into one coordinator per
   conversation whose first item is the create, and delete
   `use-conversation-starts.ts` and the `start` special case in
   `useActiveConversation`. The behavior must not change: the URL changes at
   once, retries reuse the same ID and request ID, and a refused create restores
   the text on the new-chat page. Test 2 above and the hook tests from item 1
   must pass before and after the change.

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
