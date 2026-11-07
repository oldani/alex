# Alex web workspace

## Run

From the repository root:

```sh
npm ci
npm run dev -w @alex/web
```

Open http://localhost:5173.

Projects, folders, git status, provider credentials, and defaults use the live
backend on your computer. Replies and conversations are still simulated, and
attachments are kept by name only. Run `npm run dev` from the root to start both
apps.

Conversations reset on reload. Projects, provider connections, the default
model, and default thinking (Medium) persist in the backend SQLite database.
Composer selections use real authenticated models and supported thinking levels;
New chat resets them to the saved defaults. The theme is persisted under
`alex-theme` in localStorage. Alex follows the system until you toggle it with `d`.

## Providers and defaults

Open Settings → Providers to save an API key or sign in with an Anthropic or
OpenAI subscription. Status updates live across tabs. Keys stay in password
inputs and clear after saving; tokens never reach the browser. Removing a saved
credential requires confirmation. Environment-sourced connections cannot be
removed from Alex.

Sign-in opens a dialog with the provider page, copyable address, status, and
prompt. On a phone, paste the code or final redirect address if localhost does
not reach your PC. Closing the dialog cancels sign-in. Settings → General saves
the defaults for new conversations. See the root README for environment keys
and credential backup precautions.

The model picker groups available models by provider. Thinking levels are
capitalized pi-ai names and clamp to supported levels when the model changes.
The thinking picker is hidden for non-reasoning models. With no model available,
the composer is disabled and offers Connect provider. A missing saved default
falls back to the first available model with an inline notice.

## Projects and conversations

Choose a project or no project before sending the first message. Conversations
keep that association: neither the composer, palette, nor shortcuts can change
it afterward. Before the first message, git projects show their current branch
(or detached HEAD) and an uncommitted-changes dot, refreshed when the composer
gains focus. The branch control is read-only: switch branches in your terminal.

Add projects through the folder browser. Type a full path or filter after the
last slash; Enter opens a folder, Tab completes it, Backspace at a slash goes
up, and ⌘Enter adds the current folder. Type a dot to see hidden folders.
Listings are debounced by 100 ms, stale requests are cancelled, and git roots
have a badge. The backend supplies real absolute paths and the `~` display
prefix; the browser never guesses its home directory. Duplicate canonical paths
(including symlink aliases) show **Already added** and a button to select the
existing project. Other errors appear inline.

Rename or remove projects from the picker’s **Manage projects** group. Removal
never deletes disk files. Missing folders are disabled with **Folder not found**
and can still be removed. The picker and sidebar filters share the live
`projects` topic across tabs. Adding a project during an existing conversation
does not change that conversation’s project. Old mock conversations whose
project no longer exists show **Project removed**.

New chat uses the current project unless exactly one sidebar project filter
(or No project) is checked. Filters do not alter existing threads.

Routes are `/`, `/?project=<id>`, and `/t/<threadId>`. Browser back and forward
work. The sidebar becomes a modal drawer below 768px. Thread rows have one Tab
stop; arrow keys move focus and Enter opens a thread.

There are no toast notifications; errors appear inline.

## Shortcuts

Use Ctrl instead of ⌘ on Windows/Linux. Global shortcuts pause while an overlay
is open. Bare `d` works only outside editable controls and overlays and ignores
key repeats. Touch screens hide keyboard hints.

| Action                                  | Keys                |
| --------------------------------------- | ------------------- |
| New chat                                | ⌘N / ⌘⇧O            |
| Command palette                         | ⌘K                  |
| Toggle sidebar                          | ⌘B                  |
| Focus composer                          | ⌘L                  |
| Search threads                          | ⌘⇧F                 |
| Previous / next thread                  | ⌥↑ / ⌥↓             |
| Waiting thread 1–9                      | ⌘1…9                |
| Switch project before starting a thread | ⌘P / ⌘⇧P            |
| Cycle model                             | ⌘⇧M                 |
| Cycle thinking                          | ⌘⇧T                 |
| Stop run                                | Esc in the composer |
| Settle / reopen                         | ⌘⇧Enter             |
| Add project                             | ⌘⇧N                 |
| Toggle theme                            | d                   |

Normal browser tabs reserve keys such as ⌘N and ⌘P; use alternates or install
the PWA. ⌘W and ⌘Q still close installed windows.

## Data and PWA

`src/features/projects/` validates the real project, directory, and git responses
at the network boundary. The `projects` socket topic owns the project list;
HTTP commands add, rename, and remove rows.

`src/features/workspace/data.ts` defines the remaining mock conversation contract.
The in-memory adapter adds a random 100–300 ms delay; `?latency=0` disables it.
Replies stream over roughly 1.5 seconds. Stop retains partial text.
The seed Working thread stays working until stopped.

```sh
npm run build -w @alex/web
npm run preview -w @alex/web -- --host 127.0.0.1
```

The production app uses a standalone manifest and automatically updating
app-shell service worker. There is no offline data persistence. “Install Alex”
appears in the palette only when the browser fires `beforeinstallprompt`.
Safari Add to Dock behavior has not been verified.

## Checks

```sh
npm run typecheck
npm test
npm run build
```

## Live foundations

`src/lib/api.ts` parses API errors; `socket.ts` owns one lazy same-origin
WebSocket with heartbeat, backoff, and active-topic resubscription.
`view-store.ts` applies immutable Chord patches for `useSyncExternalStore`.
`conversation-transcript.ts` exposes the browser-safe durable transcript.
A subscription can supply `resume: () => transcript.resume`; the socket converts
durable's numeric cursor to the wire protocol's string.

The shared connection banner observes that socket without opening it.
Provider status uses a live subscription as soon as the app opens. The banner
shows “Can't reach Alex on your computer” and a reconnect countdown on disconnect.
The provider and login payloads are checked at the network boundary; model and
settings hooks refetch after provider changes.

Vite proxies HTTP and WebSocket `/api` requests to `127.0.0.1:3000`.
The production backend serves `dist` on the API's origin; the service worker
never handles `/api/` navigations. Follow the root README for Tailscale Serve.

For optional phone development, point `tailscale serve --bg 5173` at Vite,
add your exact `ts.net` name to Vite's `server.allowedHosts`, and set the
same name in backend `ALEX_ALLOWED_HOSTS`. Do not use an unrestricted
`allowedHosts: true`.

Real-phone testing is still needed for the software keyboard, safe areas,
touch feel, browser chrome resizing, and installed-mode behavior.
