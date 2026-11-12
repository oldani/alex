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

**Phase 2:** conversations are intentionally unavailable until the worker migration
in phase 3. Existing conversation pages show the removed API's error state. There
is no fake transcript, replacement REST server, or legacy WebSocket connection.
Projects, provider sign-in, defaults, resources, and devices already use Chord.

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

Legacy conversation transport helpers remain for phase 3, but no removed socket
is opened. Drafts are still local to the tab. Chord supplies data hooks, not our
layout or components.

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
the closest supported level. New-chat defaults work now; sending resumes in phase 3.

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

The device/session bootstrap is the authenticated `GET /owner/session`; all device
operations go over the Chord contract. Signing out immediately closes that device's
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
`@../x/` and `@~/notes/` can search other folders. `/` completion lists skills and
prompt templates alongside built-ins. The resource panel shows context files,
skills, prompts, and diagnostics. Conversation-scoped resources and command
execution return with phase 3.

## Layout and shortcuts

The sidebar becomes a drawer below 768px. Settings uses horizontal navigation on
small screens and a side rail on larger screens. Keyboard shortcuts pause in
other overlays; Ctrl substitutes for ⌘ on Windows/Linux. Conversation-specific
shortcuts remain in the UI but cannot act on conversations during this phase.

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

Headless Chromium verified the built page, CSS, manifest, service-worker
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
