# Alex web workspace

## Run and sign in

From the root, run `npm ci && npm run dev`, then open the printed **Dev** owner
link at `http://localhost:5173/owner#…`. For another link:

```sh
npm run owner-link -- http://localhost:5173
```

Vite proxies `/chord` (WebSocket), `/owner`, `/signin`, and `/signout` to the
loopback backend. Its fixed development relay headers preserve the browser's
localhost origin and cookie behavior. Production uses `npm run build && npm start`:
the Chord server serves the built app and data contracts on one origin.

**Phase 3:** every conversation runs in a separate worker. Chat, sidebar status,
projects, provider sign-in, defaults, resources, and devices all use Chord over the
same connection. There are no conversation REST endpoints or legacy sockets.

## Chord client

`src/lib/chord.ts` owns one client host and a cookie-authenticated `/chord` link.
`HostProvider` makes it available to `useHold`/`useWatch`; the small `useContract`
helper observes reference errors and guards a page reload on contract mismatch.
Contracts and their inferred types are imported from each backend plugin's
`contract.ts`, through the browser-safe `@alex/app/v1` API.

`src/lib/reconnect.ts` backs off from 250 ms to five seconds. Short-lived
connections do not reset backoff. Stable connections do, and waking a tab or
coming back online retries promptly. A lost owner cookie sends the browser to
`/signin`, rather than reconnecting forever. The connection banner shows the retry
countdown. A contract/protocol change reloads once, with a sessionStorage guard
against reload loops.

The sidebar holds `Conversations` and `ConversationStatus`; reading it never
starts a worker. A conversation holds `Chat`, follows its `view`, `meta`, and
`stats`, and pages history through `Chat.entries` with `ConversationTranscript`.
Entry IDs are numbers scoped to the worker; conversation URLs use UUIDv7 IDs.
A failed worker shows its error and **Retry** (`retryWorker`; Chord reserves
`retry`). Deletion shows a deleted/not-found page.

Sending never waits for the connection: messages go into the conversation's
outbox, show at once ("Sending…", "Queued"), and are sent in order when connected.
A refused message returns to the composer. Stop returns unsent and queued
messages to the composer. New conversations use page-chosen IDs and open
immediately. Renames, settle, model, project, settings, and device changes show at
once and roll back with an error on failure. The composer's text is saved to the
conversation's worker (`Chat.draft`), so a draft follows you between devices.
Before a conversation exists, the new-chat text is kept for the page's life.
Unread answers are bold with a dot in the sidebar until the conversation shows
its newest entry. The sidebar filter and search, the settings tab, and each
transcript's scroll anchor survive remounts in Chord page state.

The sidebar search asks the server (`Search.search`, 150 ms after typing) and
never starts a worker: conversations whose title or project name match, then
message hits with their snippet (matches in `<mark>`, rendered as text). Opening a
hit loads the entries around it into the transcript (gaps link to the rest),
scrolls to it, and highlights it briefly. The project filter is sent with the
search, so the server finds the best matches within it, including conversations
older than the sidebar's newest 500.
Settings → General rebuilds the index, with its progress.

Chord 1.5.2 has no disabled `useHold`: the optional conversation hook uses the
same hold/release lifecycle directly, so the new-chat draft never opens a worker.
Chord supplies data hooks, not our layout or components.

## Providers and defaults

Open **Settings → Providers** to save an API key or sign in using an Anthropic or
OpenAI subscription. Status/model updates are live across browsers; credentials
never leave the backend. Removing a saved credential is confirmed. Environment
connections cannot be removed in the app.

On a phone, paste the code or final redirect address if a localhost callback does
not reach the computer. Closing the login dialog cancels the flow. A stale or
second prompt answer is refused. An invalid external `auth.json` edit appears
inline while the last good credentials remain usable.

**Settings → General** saves the default model, thinking level, and thinking-block
visibility. Models are grouped by provider; unsupported thinking levels clamp to
the closest supported level. New conversations use these defaults.

## Devices

**Settings → Devices** shows every signed-in browser, its label, creation time,
last-used time, and **This device**. Usage timestamps update at most once a minute.
You can rename devices and sign them out individually. **Sign out all devices**
requires confirmation and signs this browser out too.

**Create sign-in link** generates a one-use invitation with a QR code, a ten-minute
countdown, and Copy link. Generate new replaces the displayed invitation; expired
links and QR codes are hidden. Treat the link as a password. With no public URL,
the screen warns that a local link only works on the host computer. Set
`ALEX_PUBLIC_URL` to your HTTPS proxy origin to add a phone.

All device operations go over the Chord contract; the link uses this page's origin
when no public URL is configured. Signing out immediately closes that device's
live link, without ending another browser's views.

## Projects, files, and resources

Add folders through the folder browser. Type a full path or filter after the last
slash. Enter opens a folder, Tab completes it, Backspace at a slash goes up, and
⌘Enter adds the current folder. Type a dot to reveal hidden folders. Canonical
paths, including symlink aliases, are deduplicated; duplicates offer **Select
existing project**. The server supplies `~` display paths.

Manage projects from the picker: rename or remove them without deleting files.
Missing folders are marked unavailable. The draft composer shows git branch or
detached HEAD and dirty status, refreshed on focus. Branches are read-only; switch
in your terminal. Project metadata is shared across signed-in browsers.

Draft `@` completion searches the selected project's files; queries such as
`@../x/` and `@~/notes/` can search other folders. `/` completion lists prompt
templates and skills. The resource panel shows context files,
skills, prompts, and diagnostics. Open conversations load resources and search
files in their worker, including scratch folders. Prompt templates and `/skill:`
commands expand at admission; any other slash text is sent as typed. Model,
thinking, rename, and settle are controls in the UI, not composer commands.

## Layout and shortcuts

The sidebar becomes a drawer below 768px. Settings uses horizontal navigation on
small screens and a side rail on larger screens. Keyboard shortcuts pause in
other overlays; Ctrl substitutes for ⌘ on Windows/Linux.

| Action                 | Keys      |
| ---------------------- | --------- |
| New chat               | ⌘N / ⌘⇧O  |
| Command palette        | ⌘K        |
| Toggle sidebar         | ⌘B        |
| Focus composer         | ⌘L        |
| Choose project         | ⌘P / ⌘⇧P  |
| Cycle model / thinking | ⌘⇧M / ⌘⇧T |
| Add project            | ⌘⇧N       |
| Toggle theme           | d         |

The theme persists in localStorage and otherwise follows the system. Production
HTML includes a per-response nonce on the early theme script to avoid a flash.

## PWA and verification

The manifest, icons, service worker, and registration script are public, so the
app can be installed before signing in. Scripts and styles have explicit MIME
types; content-hashed assets use immutable private caching. The service worker
precaches assets, **never HTML or authentication pages**: app navigation must get
its owner gate and fresh CSP nonce from the server. There is no offline data store.

Headless Chromium also verified a worker-backed transcript, reload/late join,
a narrow viewport without horizontal overflow, and no browser errors.
Earlier checks verified the built page, CSS, manifest, service-worker
registration, two-browser device sign-in through a QR link, and sign-out while the
other browser remains usable. Narrow layouts were inspected in Chromium. Real
phone keyboard, safe-area, touch, and installed-mode behavior still need hardware
verification. Real accounts and an HTTPS proxy are not exercised by automated
tests; providers use pi-ai's faux implementation only.

```sh
npm run format:check
npm run typecheck
npm test
npm run build
```

Vitest covers pure selection/composer logic, the link countdown, and reconnect
backoff, wake, timeout, and cancellation cases. Worker-based Playwright coverage is
phase 7, not part of this phase.
