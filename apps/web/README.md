# Alex web workspace

## Run

From the repository root:

```sh
npm ci
npm run dev -w @alex/web
```

Open http://localhost:5173. The backend is not used: replies, folders, branches,
projects, and threads are simulated. The folder browser does not access your
actual disk. Files are attached by name only; nothing is uploaded or written.

Threads and projects reset on reload. Model and thinking (default Medium) are
shared across the session, not per thread. Only the theme is persisted, under
`alex-theme` in localStorage. Until a theme is chosen, Alex follows the system.
There is no “Use system” option.

The async `WorkspaceData` contract in `src/features/workspace/data.ts` is the
replacement point for a backend. `mock-store.ts` implements it with in-memory
state and notifications. Responses take 100–300 ms; `?latency=0` disables this
delay for tests. Simulated replies stream over roughly 1.5 seconds; Stop keeps
the partial reply. The seed Working thread stays working until stopped.

## Projects and navigation

- Click the plain project name in the welcome heading or above an active
  thread’s composer to switch context without losing the draft.
- Add a project using the folder browser. Type a full path or filter after the
  last slash; Enter opens a folder, Tab completes it, Backspace at a slash goes
  up, and ⌘Enter adds the current folder. Hidden folders require typing a dot.
- Duplicate folder paths cannot be added. Adding a project changes the current
  context without navigating away from the active conversation.
- Sidebar filters do not change the active thread. New chat uses the current
  project, unless exactly one project (or No project) is checked.
- Routes are `/`, `/?project=<id>`, and `/t/<threadId>`. Browser back/forward
  works. The thread list has one Tab stop; arrows move focus and Enter opens.
- Working and Settled groups start collapsed. The sidebar becomes a modal
  Sheet drawer below 768px.

## Shortcuts

On Windows/Linux, use Ctrl instead of ⌘. Shortcuts with ⌘ or ⌥ work in text
fields. While a modal/menu is open, global shortcuts pause; Escape and the
overlay’s own keyboard navigation remain available. Bare `d` ignores repeats
and works only outside editable controls and overlays. Hints are hidden on
`(hover: none)` screens, but a hardware keyboard still works.

| Action                   | Keys                            |
| ------------------------ | ------------------------------- |
| New chat                 | ⌘N / ⌘⇧O                        |
| Command palette          | ⌘K                              |
| Toggle sidebar           | ⌘B                              |
| Focus composer           | ⌘L                              |
| Search threads           | ⌘⇧F                             |
| Previous / next thread   | ⌥↑ / ⌥↓                         |
| Waiting thread 1–9       | ⌘1…9 / ⌘⌥1…9                    |
| Switch project           | ⌘P / ⌘⇧P                        |
| Cycle model              | ⌘⇧M                             |
| Cycle thinking           | ⌘⇧T / ⌘⌥T                       |
| Stop run                 | Esc, with focus in the composer |
| Settle / reopen          | ⌘⇧Enter                         |
| Add project              | ⌘⇧N / ⌘⌥N                       |
| Settings / shortcut help | ⌘/                              |
| Toggle theme             | d                               |

The typed list in `src/features/shortcuts/shortcuts.tsx` supplies actions,
enabled states, key matching, palette rows, help, and tooltip hints. The app
captures matching keys before the generated SidebarProvider’s built-in ⌘B
listener, preventing double toggles and changes behind modals. Desktop sidebar
state is controlled in memory, bypassing the provider’s cookie-writing setter.

Normal browser tabs reserve shortcuts such as ⌘N and ⌘P. Use the alternates or
install the PWA. ⌘W and ⌘Q still close installed windows.

## Installable PWA

```sh
npm run build -w @alex/web
npm run preview -w @alex/web -- --host 127.0.0.1
```

Open the preview URL in Chromium. The app-shell service worker is generated
only for production builds, updates automatically, and caches static assets.
There is no offline data persistence. The manifest uses standalone display and
placeholder ✳ icons. “Install Alex” appears in the palette only after
`beforeinstallprompt`; otherwise use browser-provided installation controls.
There is no additional installed-mode detection. Safari Add to Dock behavior
has not been verified.

## Verification

```sh
npx playwright install chromium webkit
npm run typecheck
npm run e2e -w @alex/web
```

Playwright starts the dev server and a built production preview automatically. Saved specs in `e2e/` run
against Chromium and WebKit at 1440, 390, and 320px widths, with `?latency=0`.
They cover every shortcut and alternate, streaming and stopping, attachments
(picker/drop/paste), project selection and drafts, folder navigation, filtering,
history, shared run settings, theme persistence, drawer focus/dismissal/resize,
touch hints, overflow, and removed prototype controls. Failure traces are
retained in ignored `test-results/`.

A production spec also checks the standalone manifest, controlling service worker,
no API requests, and offline app-shell loading without persisted conversation data. No Vitest or AI SDK is used.
The generated UI files are kept unchanged; the unused generated Sonner wrapper
was removed in favor of Sonner directly (avoiding its Next.js theme dependency
and incompatible optional prop type). The generated non-UI syntax highlighter
has a strict optional-property fix.

**Real-phone testing is still needed** for the software keyboard, safe areas,
touch feel, browser chrome resizing, and installed-mode behavior. Desktop
emulation does not verify those. The original prototype remains in
`prototypes/agent/` until the user decides to remove it.
