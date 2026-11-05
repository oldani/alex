# Alex web workspace

## Run

From the repository root:

```sh
npm ci
npm run dev -w @alex/web
```

Open http://localhost:5173. The original prototype is at
http://localhost:5173/prototypes/agent/.

Replies, folders, branches, projects, and threads are simulated. The backend
is not used. The folder browser does not access your actual disk; attachments
are kept by name only. Nothing is uploaded or written.

Threads and projects reset on reload. Model and thinking (default Medium) are
shared across the session. Only the theme is persisted, under `alex-theme` in
localStorage. Alex follows the system until you toggle the theme with `d`.

## Projects and threads

Choose a project or no project before sending the first message. Threads keep
that association for their lifetime: neither the composer, palette, nor
shortcuts can change it afterward. Checkout and branch selection appear only
before a project thread starts.

Add projects through the folder browser. Type a full path or filter after the
last slash; Enter opens a folder, Tab completes it, Backspace at a slash goes
up, and ⌘Enter adds the current folder. Type a dot to see hidden folders.
Duplicate paths cannot be added. Adding a project during an existing thread
does not change that thread’s project.

New chat uses the current project unless exactly one sidebar project filter
(or No project) is checked. Filters do not alter existing threads.

Routes are `/`, `/?project=<id>`, and `/t/<threadId>`. Browser back and forward
work. The sidebar becomes a modal drawer below 768px. Thread rows have one Tab
stop; arrow keys move focus and Enter opens a thread.

Settings is a placeholder and does nothing. There are no toast notifications;
errors appear inline.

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
| Waiting thread 1–9                      | ⌘1…9 / ⌘⌥1…9        |
| Switch project before starting a thread | ⌘P / ⌘⇧P            |
| Cycle model                             | ⌘⇧M                 |
| Cycle thinking                          | ⌘⇧T / ⌘⌥T           |
| Stop run                                | Esc in the composer |
| Settle / reopen                         | ⌘⇧Enter             |
| Add project                             | ⌘⇧N / ⌘⌥N           |
| Toggle theme                            | d                   |

Normal browser tabs reserve keys such as ⌘N and ⌘P; use alternates or install
the PWA. ⌘W and ⌘Q still close installed windows.

## Data and PWA

`src/features/workspace/data.ts` defines the async `WorkspaceData` contract.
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
npm run build
```

Real-phone testing is still needed for the software keyboard, safe areas,
touch feel, browser chrome resizing, and installed-mode behavior.
The original `prototypes/agent/` is retained and is not imported by production.
