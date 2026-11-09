# Alex web workspace

## Run

From the repository root:

```sh
npm ci
npm run dev
```

Open http://localhost:5173. Vite proxies HTTP and WebSocket `/api` requests to
`127.0.0.1:3000`. The production backend serves the built app on the API's origin.

## Conversations

Connect a provider in **Settings → Providers**, choose a project or **No project**,
and send the first message. This creates a durable conversation and starts the
agent. Project conversations work in that folder; standalone conversations work
in a private scratch folder on the backend computer.

Alex can read, write, edit, and run shell commands. Assistant Markdown, thinking,
and tool output stream over the shared socket. Code blocks have Copy buttons;
edit calls show diffs. Codemode keeps a compact preview of the highlighted script
(up to 10 lines), its latest eight tool calls, and five lines of output. Call status
icons and a failed-call count remain visible even when the script succeeds; expand
for all calls, error details, and output. Long wrapped lines are height-limited in
the preview, and full-output file paths stay visible. Script failures open in full.
Other tool output collapses when a call finishes, except errors.
Thinking starts collapsed; its default visibility is saved in settings.

- Enter sends when idle and steers while working. Shift+Enter inserts a newline.
- Alt+Enter queues a follow-up, or starts a run when idle. The send menu offers
  the same action. Withdraw queued messages above the composer.
- Esc in the composer, or Stop, stops the run. Failed runs show a reason and a
  Continue button when continuation makes sense.
- Model and thinking changes apply to the next model request, including during
  a run. Before creation, selections are local and seeded from saved defaults.
- Click the header title to rename it; Enter saves and Esc cancels. A generated
  title replaces the initial first-line title after the first completed run,
  unless you have renamed it.
- Settle an idle conversation, then reopen it whenever needed. Delete is
  confirmed and irreversible: it stops the run and removes its scratch folder,
  but never deletes a project folder.

Conversations survive browser reloads and backend restarts. Closing a tab does
not stop a run. Late-joining tabs see the current partial answer and tool output;
reconnections resume from the newest entry already received. Long conversations
start with the newest page. Scroll to the top for earlier messages; a missing
range after reconnection has a **Load missing messages** button. Scrolling up
stops following the stream; **Jump to latest** resumes it.

Unsent text is stored per conversation in `sessionStorage`, not on the server.
The footer shows model, thinking, context usage, tokens, and cost. Images already
in history have previews; Alex doesn't upload attachments: reference files with
`@` instead.

## Files and commands

- Type `@` at the start of a word to search the conversation's (or the draft
  project's) files. ↑↓ move, Enter or Tab inserts, Esc closes. Folders keep the
  list open inside them; queries like `@../x/` or `@~/notes/` search other
  folders, as in pi. References are highlighted in the box and sent as text.
- Type `/` at the start of a message for commands with their descriptions and
  argument hints: `/model`, `/thinking`, `/settle`, `/rename`, prompt
  templates, and `/skill:<name>`. Templates and skills are sent as messages and
  expanded by the backend; the transcript shows the expanded text. Use the
  shortcuts for a new conversation and Settings.
- The top of each conversation (and the new-conversation page) lists what was
  loaded, like pi's startup header: `[Context]`, `[Skills]`, `[Prompts]`, and
  `[Warnings]`, each expandable to paths and descriptions. See the root README
  for where Alex looks.

Routes are `/`, `/?project=<id|none>`, and `/c/<conversationId>`. Unknown and deleted conversations show a not-found
page. The sidebar lists real conversations by working, waiting, and settled
status, with project filters and search. Below 768px it becomes a modal drawer.
Conversation rows have one Tab stop; arrow keys move focus and Enter opens a row.

## Providers and defaults

Save an API key or sign in with an Anthropic or OpenAI subscription in
**Settings → Providers**. Provider status updates across tabs. Credentials stay
on the backend; removing a saved credential requires confirmation.
Environment-sourced connections cannot be removed from Alex.

On a phone, paste the code or final redirect address if localhost does not reach
your PC. Closing the sign-in dialog cancels the attempt. See the root README for
environment keys, provider terms, and credential backup precautions.

**Settings → General** saves the default model, thinking level, and thinking-block
visibility. The model picker groups authenticated models by provider. Thinking
levels clamp to the selected model's supported levels; the picker is hidden for
non-reasoning models. New chat restores the saved defaults. An unavailable default
falls back to the first available model with a notice. Existing conversations
keep their model; choose an available model or reconnect its provider to send.
Errors appear inline, not in toasts.

## Projects

Choose a project before the first message; existing conversations keep that
association. The composer shows the current branch or detached HEAD and a dirty
indicator, refreshed on focus. The branch is read-only: switch it in your terminal.

Add projects through the folder browser. Type a full path or filter after the
last slash; Enter opens a folder, Tab completes it, Backspace at a slash goes up,
and ⌘Enter adds the current folder. Type a dot to see hidden folders. The backend
supplies real paths and the `~` display prefix. Duplicate canonical paths,
including symlink aliases, offer **Select existing project**.

Rename or remove projects from **Manage projects** in the picker. Removing a
project never deletes its files or conversation history. Those conversations
show **Project removed** and retain their stored working directory. Missing
folders are disabled with **Folder not found** and can still be removed.

New chat uses the current project unless exactly one sidebar project filter
(or No project) is selected. Filters never change existing conversations.

## Shortcuts

Use Ctrl instead of ⌘ on Windows/Linux. Global shortcuts pause in overlays.
Bare `d` ignores editable controls and key repeats. Touch screens hide key hints.

| Action                            | Keys                |
| --------------------------------- | ------------------- |
| New chat                          | ⌘N / ⌘⇧O            |
| Command palette                   | ⌘K                  |
| Toggle sidebar                    | ⌘B                  |
| Focus composer                    | ⌘L                  |
| Search conversations              | ⌘⇧F                 |
| Previous / next conversation      | ⌥↑ / ⌥↓             |
| Waiting conversation 1–9          | ⌘1…9                |
| Switch project before starting    | ⌘P / ⌘⇧P            |
| Cycle model                       | ⌘⇧M                 |
| Cycle thinking                    | ⌘⇧T                 |
| Expand / collapse thinking blocks | ⌘⇧H                 |
| Expand / collapse tool output     | ⌘O                  |
| Send / steer                      | Enter               |
| Queue follow-up                   | Alt+Enter           |
| Insert newline                    | Shift+Enter         |
| Stop run                          | Esc in the composer |
| Settle / reopen                   | ⌘⇧Enter             |
| Add project                       | ⌘⇧N                 |
| Toggle theme                      | d                   |

Browsers reserve keys such as ⌘N and ⌘P; use alternates or install the PWA.
⌘W and ⌘Q still close installed windows. The theme persists as `alex-theme` in
localStorage; Alex follows the system until you toggle it.

## Data and PWA

`src/features/conversations/` owns validated metadata, mutations, socket replicas,
transcript paging, and pure render selectors. Durable's `ConversationTranscript`
merges windowed views; the HTTP loader preserves page-continuation signals while
using entry bounds rather than storage cursors. Mutation transport retries reuse
the original request ID. `lib/socket.ts` owns one lazy same-origin WebSocket with
heartbeat, backoff, and resubscription. `lib/view-store.ts` applies immutable Chord
patches. The shared banner shows a reconnect countdown when the backend is offline.

```sh
npm run build -w @alex/web
npm run preview -w @alex/web -- --host 127.0.0.1
```

The production app has a standalone manifest and an app-shell service worker.
There is no offline conversation storage; the service worker never handles
`/api/` navigations. See the root README for Tailscale Serve and PWA installation.

For phone development, point `tailscale serve --bg 5173` at Vite, add your exact
`ts.net` name to Vite's `server.allowedHosts`, and set the same name in backend
`ALEX_ALLOWED_HOSTS`. Never use unrestricted allowed hosts.

Chromium browser checks cover the real durable flow with a faux provider,
late join/reconnect, multi-page history, and 320/390px layouts. Physical-phone
keyboard, safe-area, touch, browser-chrome, and installed-mode behavior still
need hardware verification. Real provider accounts are not used in tests.

## Checks

```sh
npm run format:check
npm run typecheck
npm test
npm run build
```
