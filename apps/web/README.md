# Web

`apps/web` is the Alex interface, built with Solid 2, ui-sdk, and Pierre, and
styled to [`DESIGN.md`](../../DESIGN.md). Alex serves the build from
`dist/client`. The page talks to the backend over Chord.

Read the Solid 2 primer in [`AGENTS.md`](AGENTS.md) before you change code.
[`docs/behavior.md`](../../docs/behavior.md) lists the product rules.

## Commands

Run these commands from the repository root. The root `build`, `typecheck`,
and `test` scripts include the web app.

| Command                  | What it does                                       |
| ------------------------ | -------------------------------------------------- |
| `npm run web -- dev`     | Dev server on `http://127.0.0.1:3001`              |
| `npm run web -- build`   | Type-checks and builds `dist/client`               |
| `npm run web -- preview` | Serves the build on port 3001, with the same proxy |

## Run the dev server against your backend

1. Start Alex with `npm start`. It listens on `http://127.0.0.1:3000` by
   default. If Alex runs elsewhere, set `ALEX_BACKEND_URL`.
2. Run `npm run web -- dev`.
3. Sign in with `npm run owner-link -- http://127.0.0.1:3001`.

The dev server listens on `127.0.0.1` only, because its proxy acts as the
owner.

The proxy forwards `/chord`, `/voice`, `/owner`, `/signin`, and
`/artifact-frame` to the backend. It rewrites `Origin` to the backend's
origin, because the backend refuses other origins. It adds no `X-Forwarded-*`
headers, because the backend refuses them on loopback.

## Where code lives

- `src/components/ui/` holds Reef's wrappers, one for each ui-sdk component.
  These files import nothing from `data/`, `state/`, `lib/chord/`, or another
  component group.
- `src/components/<group>/` holds app components for one part of the screen.
- `src/data/` holds the `AppData` seam over Chord. The app has no offline mode
  and no fixture mode.
- `src/state/` holds screen state and the memos derived from it.
- `src/lib/chord/` holds the connection and the Chord primitives.

## Rules that are easy to break

### Folders

- Files and Changes always name their folder. On `/`, the folder is the
  project's checkout (`ProjectFiles`). On `/c/:id`, the folder is the
  conversation's own folder (`ConversationFiles`). Never show or write the
  project's checkout in a conversation's place.
- Holding `ConversationFiles` wakes the conversation's worker.
- Each folder has one unwatched owner, made by `createFolder` in
  `state/folder.ts`. The panels, the top bar's count, and the review form all
  read that reference, so opening a panel never waits.
- A visible panel also holds the folder watched with `useWatch`. The panel
  holds it only to keep the watcher on, and reads nothing from it.
- The panels cache reads by query. An unchanged answer keeps its object, so an
  open diff doesn't render again.
- Changes shows a loading state or an error until the folder's state arrives.
  It never shows "Working tree clean" before then.

### State

- Each module in `state/` owns one store and changes it only through named
  operations. The modules are `layout`, `right-panel`, `dialogs`,
  `ui-memory`, `sidebar`, `project`, and `draft`. `AppState` combines them and
  exposes no raw setter.
- `AppState` creates one `createConversationState` for each `/c/:id`. On a
  switch, it disposes the old state with its holds and late callbacks.
- `ConversationScope` provides that state only around the parts of the page
  that belong to the conversation.
- `memory.conversation(id)` holds what must outlast a visit, for the page's
  whole life. It holds the composer text, the outbox, the last error, and a
  search hit. A late reply, such as Stop's restored messages or a refusal,
  always finds it.

### Sending

- Every message goes through the conversation's outbox in `state/outbox.ts`.
  The outbox shows the message at once and sends messages in order. It retries
  a lost answer with the same request ID. A refused message goes back to the
  composer.
- A message goes to the conversation it was typed in, even if the owner
  switches before it's sent. The composer clears only if it still holds the
  sent text.
- Every send, including the first message, goes through `prepareMessage`. It
  adds the comments, marks outdated ones, and checks the million-character
  limit.
- A new conversation's submission stays apart from the editable draft. A
  refused submission comes back ahead of newer typing. A submission with no
  answer keeps its IDs, so sending it again reaches the same conversation.
- The first message opens the conversation at once and shows the message as
  sending. Nothing holds the conversation until it exists. Until its folder
  exists, the right column shows no checkout.
- The `/` page preloads the code of `/c/:id`, so opening a new conversation
  never waits on the network.
- If the server refuses a start, or never answers, the page returns to `/`
  with the text. It returns only if the owner is still on that conversation.
- The composer must write `<review-comments>` exactly as the transcript
  parser expects. Otherwise the transcript shows the block as plain text.
- `/review <args>` fills in the review form only in the conversation it was
  typed in.

### Rendering

- Markdown renders from its syntax tree (mdast), never as HTML.
- The `@` file menu renders its own items instead of using a trigger loader.
  A trigger loader waits 150 ms and empties the list on every level change.
  The menu waits 60 ms per search, and keeps older results visible meanwhile.
  Entering a folder cancels the menu's close, so the menu never blinks.
- On desktop, a full-screen artifact keeps the same element in place, so the
  page in the frame keeps its state.

### Right column history

- The right column's state lives in the current history entry, through
  `state/panel-history.ts`. It never adds an entry, so Back still leaves the
  page.
- Reload, Back, and Forward restore the right column. Switching conversations
  closes Activity. On a phone, the drawer starts closed after a reload.
- The page reads the entry as untrusted data with a version. An entry that it
  can't read shows the defaults.
- The only other browser storage is a `sessionStorage` flag. The flag stops a
  loop of reloads after a contract mismatch.

## Commands and keys

`state/commands.ts` defines each app-wide command once. The layout binds the
command's keys, and the command palette lists it. Off Apple platforms, Ctrl
replaces ⌘. Shortcuts pause while a dialog is open.

| Action                            | Keys    |
| --------------------------------- | ------- |
| New conversation                  | ⌘⇧O, ⌘N |
| Command palette                   | ⌘K      |
| Toggle sidebar                    | ⌘B      |
| Focus the composer                | ⌘L      |
| Previous, next conversation       | ⌥↑, ⌥↓  |
| Open waiting conversation 1–9     | ⌘1 … ⌘9 |
| Choose a project (on `/`)         | ⌘⇧P     |
| Choose a model and thinking       | ⌘⇧M     |
| Expand or collapse thinking       | ⌘⇧H     |
| Show activity                     | ⌘⇧A     |
| Settle or reopen the conversation | ⌘⇧↵     |
| Add project                       | ⌘⇧N     |
| Settings                          | ⌘,      |
| Stop the run (in the composer)    | Esc     |

In the composer, Enter sends a message or steers a running turn. Alt+Enter
queues a follow-up. Esc stops the run and puts unsent and queued messages back
in the composer.

## Not built yet

These features need backend work first:

- `+/−` line counts on changes
- Ahead and behind counts, with push and pull
