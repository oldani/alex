# web2

A second Alex interface, built in Solid 2 with ui-sdk and Pierre, styled to
[`DESIGN.md`](../../DESIGN.md) (Reef). It is growing toward feature parity
with `apps/web`. Alex keeps serving `apps/web`; web2 runs on its own server
and talks to the same backend over Chord.

Read [`AGENTS.md`](AGENTS.md) (the Solid 2 primer) before you change code.

## Commands

Run them from the repository root:

| Command                   | What it does                                       |
| ------------------------- | -------------------------------------------------- |
| `npm run web2 -- dev`     | Dev server on `http://127.0.0.1:3001`              |
| `npm run web2 -- build`   | Type-checks and builds `dist/client`               |
| `npm run web2 -- preview` | Serves the build on port 3001, with the same proxy |
| `npm run web2:check`      | Type-check, tests and build                        |

`npm run build`, `npm run typecheck` and `npm test` at the root leave web2
out, so a web2 problem never blocks an Alex update.

## Run against your backend

Alex keeps serving `apps/web`. web2 runs its own server on loopback and
proxies the backend's endpoints, so the browser sees one origin:

1. Start Alex as usual (`npm start`), on `http://127.0.0.1:3000` by default.
   Set `ALEX_BACKEND_URL` when it runs elsewhere.
2. Run `npm run web2 -- dev` (or `npm run web2 -- build && npm run web2 --
   preview`). Both listen on `127.0.0.1:3001` only: the proxy speaks for the
   owner, so it never listens on another interface.
3. Sign in with `npm run owner-link -- http://127.0.0.1:3001`. The link opens
   `/owner#…` on web2's origin and the proxy forwards it. The owner cookie is
   scoped to the host, so it works on web2's port too.

The proxy sends `/chord` and `/voice` (WebSockets), `/owner`, `/signin` and
`/artifact-frame` to the backend. It rewrites `Origin` to the backend's own, on requests and on
socket upgrades, because the backend refuses requests from other origins,
and it adds no `X-Forwarded-*` headers, which the backend refuses on
loopback unless a relay vouches for them.

## Layout

- `src/components/ui/`: Reef's design-system layer, one styled wrapper per
  ui-sdk component. UI only: it imports nothing from `data/`, `state/`,
  `lib/chord/` or another component group.
- `src/components/<group>/`: app components that change together for one
  part of the screen.
- `src/data/`: the `AppData` seam, over Chord. There is no offline or fixture mode: web2 always
  runs against a backend.
- `src/state/`: screen state and the memos derived from it.
- `src/lib/chord/`: the connection and the Chord primitives.

Rules that are easy to break:

- Files and Changes read one folder, named by an explicit target: the
  selected project's checkout on `/` (`ProjectFiles`), and the conversation's
  own folder on `/c/:id` (`ConversationFiles`), which may be a worktree. Never
  show or write the project's checkout in a conversation's place. Holding
  `ConversationFiles` wakes the conversation's worker, like opening it does.
- A folder is held unwatched by its owner (`createFolder` in
  `state/folder.ts`): the conversation's state, or the project choice on
  `/`. The panels, the top bar's count and the review form read that one
  reference and its cache, so opening a panel waits for nothing. While
  Files, Changes or the review form shows, it also holds the folder watched
  (`useWatch`), only to keep its watcher on: nothing is read from that
  reference, which is live only once `git status` and the watcher have
  started. Its refreshes reach the unwatched reference through the same
  server-side folder.
- On the new-conversation screen, press the underlined project name in the
  heading to change projects. In Add project, the folder name you type starts
  right after the current path’s trailing slash.
- A new conversation's submission (its text, project, worktree and IDs) stays
  apart from the editable draft. A refused one comes back ahead of anything
  typed since; one that got no answer keeps its IDs, so sending it again
  answers the same conversation.
- Screen state lives in modules under `state/` (`layout`, `right-panel`,
  `dialogs`, `ui-memory`, `sidebar`, `project`, the new-conversation
  `draft`), each owning its own store and changing only through its named
  operations. `AppState` puts them together and shares them through one
  context; there is no shared raw setter.
- `AppState` makes one state for the conversation on `/c/:id`
  (`createConversationState`), holding `Chat` once, and makes it anew when
  the owner switches: the old one is disposed with its holds and late
  callbacks. `ConversationScope` provides it through `ConversationContext`
  around only the parts of the page that belong to it (the page, its
  header, Activity, Reviews, Artifacts, the branch dialog), which render
  anew on a switch. A draft, or a conversation still starting, has none.
- What must outlast a visit lives in page memory per conversation
  (`memory.conversation(id)`): the composer text and its draft sync, the
  outbox, the last error and a search hit to show, so a refusal that lands
  after a switch shows when the owner comes back. It's kept for the page's
  life: a reply that lands after the owner left (Stop's restored messages, a
  refusal) always finds it.
- Messages go through the conversation's outbox (`state/outbox.ts`), kept
  for the page's life per conversation: they show at once, go out in order
  whenever the conversation is connected, and a lost answer is sent again
  with the same request ID. A refused one goes back to the composer.

## The conversation

`/c/:id` shows the current branch's transcript and the composer.

- Sending a new conversation's first message opens it at once, as apps/web
  does: its page shows the message as sending until the conversation
  exists, and holds nothing for it until then (it has no worker yet). The
  page's code is preloaded on `/`, so the jump never waits on the network.
  A start that's refused, or gets no answer, brings the owner back to `/`
  with the text, only while they're still on its page. Starts are tracked
  by conversation, so several can be under way. While one starts, the
  right column shows no checkout: nothing is read or written until the
  conversation's own folder exists.

- The transcript follows new messages while the reader is at the end
  (`ScrollArea` with `stickToEnd`) and loads earlier history as it scrolls
  up, keeping the reader's place. There is no Load earlier button.
- Text is Markdown, rendered from its syntax tree (mdast), never as HTML.
- Each tool call is one line. Pressing it opens **Activity** in the right
  column on that call, with everything about it; Back lists every call of
  the conversation.
- The right column shows one view at a time: Files, Changes, Activity,
  Reviews or Artifacts. Files and Changes are two panels over their owner's
  folder (`state/folder.ts`), made anew only for another folder, never for
  a new conversation row, and each keeps its own stack of file, diff and
  commit views while the other is shown. Their reads are cached by query:
  a refresh reads again, and an unchanged answer keeps its object, so the
  open diff or tree doesn't render again. Changes says it is loading (or
  why the folder can't be read) until the folder's state arrives, never
  "Working tree clean"; its commit list reloads only when HEAD moves. Their header
  switches between them (Files | Changes) and closes the column.
- The top bar's right-column buttons are one ui-sdk toggle group (Reviews
  and Artifacts in a conversation, then Files and Changes): pressing one
  opens its view from any other, and pressing the pressed one closes the
  column. The Changes button counts the shown folder's changes (the
  conversation's own folder on its page) on desktop and phones. Closing the
  column, from any view, makes the folder panel used last the view it opens
  on next.
- Enter sends, or steers a running turn; Alt+Enter queues a follow-up.
  Press Esc in the composer to stop the run and put unsent and queued
  messages back in the composer. Queued messages show above the composer
  and can be withdrawn.
- `/` at the start of a message completes Alex's commands (`/tree`,
  `/review`), prompt templates and skills; `@` completes the folder's files
  and folders (choosing a folder lists what's inside it). Both use
  ui-sdk's Trigger Menu on the composer's own textarea, on the
  new-conversation screen too, and the message stays plain text. Choosing
  a command with Enter or Tab runs it at once: `/tree` leaves the rest of
  the message in the box, and `/review` takes it as its arguments. Files
  are the menu's own rendered items rather than a trigger
  loader, which waits 150 ms and empties the list on every level change:
  searches wait 60 ms, earlier and cached results stay listed while a newer
  search runs, and entering a folder cancels the menu's close so it never
  blinks. On a
  touch-first device Return inserts a newline even while suggestions are
  open; a tap picks one.
- Above the start of its history, the transcript says what the conversation
  loads: context files, skills and prompts.
- A message goes to the conversation it was typed in, even when the owner
  switches while its review comments are checked; a refused one comes back
  to that conversation's composer, and its error shows only there. The
  composer clears only while it still holds what was sent.
- The composer's text follows the conversation's server draft between
  devices: a newer draft replaces it unless it has unsaved typing.
- The model picker changes the conversation's model with `Chat.configure`.
- The composer shows no context, cost or usage limits.
- Artifacts aren't tool lines: the version a call wrote shows as a card
  (HTML in a sandboxed frame served by the backend's `/artifact-frame`,
  Markdown rendered here), with Open beside the conversation, Full screen
  and Open in a new tab. The header's Artifacts button lists them in the
  right column, where one opens with a version picker and Full screen. Full
  screen covers the page as a ui-sdk modal dialog (Tab stays inside, the
  page's shortcuts pause, its menus stack over it); Esc or Exit full screen
  puts it back beside the conversation. On desktop it's the right column's
  own element, kept in place, so the page in the frame keeps its state.
- Reviews are a view in the right column, not a menu or a dialog: the
  header's Reviews button lists the conversation's reviews, and New review
  stacks the form over them (what to review, instructions, model, Report
  back when done). Its pickers (base branch, commit, range) stack over the
  form and keep what was chosen. `/review <args>` in the composer opens the
  form filled in, in that conversation only: another conversation's
  Reviews view never gets it. A refused start keeps the form as it was, with the
  reason; a lost answer is sent again with the same IDs. The review opens
  once it starts, with a bar naming its target, a link back, and Report
  back. Its first message folds the prompt behind Show prompt, and a
  report shows as a card in the reviewed conversation.
- Review comments: in the panel's file and diff views, a gutter press or a
  finished line selection opens a comment under the lines (Comment, Cite
  without a note, Cancel). A conversation's comments live in its worker and
  follow the owner between devices; a project preview's live in page memory
  until the first message carries them. The composer lists the comments the
  next message carries (pressing one opens it where it was made), and
  sending puts them in a `<review-comments>` block after the typed text,
  written exactly as apps/web writes it. The transcript folds that block
  into a card. A comment follows its lines when lines above change, and is
  sent as outdated once they're gone.
- Every send, a new conversation's first message included, is prepared the
  same way (`prepareMessage`): the typed text, its comments marked outdated
  where their lines are gone, and the server's million-character limit
  checked here, so an oversized message stays in the composer with how much
  to cut.
- The top bar holds the conversation's header: its title (press to rename),
  its worktree (branch, path, Manage worktrees), Branches, which lists every
  branch's messages and continues from the one picked, Reviews and
  Artifacts.
- The sidebar lists Needs you first; Working and Settled sit at its
  bottom, closed until opened. Each row's Settle (or Reopen) shows on
  hover and keyboard focus, and always on touch, on the title's line.
- Earlier history loads as the transcript nears its top, whether it's
  scrolled there or jumped there.

The right column's state lives in the current history entry
(`state/panel-history.ts`): whether the desktop column is open, the view it
shows (an Activity call, an artifact's version and full screen), the folder
panel used last, and each folder panel's stack of file, diff and commit
views. It never adds an entry, so Back still goes to the previous page; a
reload, Back or Forward restores the entry's panel state, except that
switching conversations closes Activity, including its drawer on phones.
It follows entries, not URLs: a hash-only move is an entry of its own, and
so is each of two entries with one URL. A phone's drawer starts closed on
reload. On a new page of another conversation, an artifact goes back to
the list and the folder panels start at their lists. The entry is read as
untrusted, under a version: one the page can't read shows the defaults.

Nothing else is kept in the browser but a `sessionStorage` flag that keeps
the contract-mismatch reload from looping.

## Commands and keys

`state/commands.ts` holds every app-wide command once: the layout registers
its keys with ui-sdk's shortcuts, and the command palette (⌘K) lists it.
The palette also searches the server: conversations by title and project
(recent ones when empty), and messages, whose snippets mark the match as
text. A message opens its conversation at the hit: on its branch, with the
history around it loaded if it was far back, scrolled to it and briefly
highlighted. The palette also starts a new conversation in a project.
Settings opens beside a section sidebar on desktop and starts at the section
list on phones. A shortcut from another view can open a specific section
directly. Back or Escape steps out of detail pages first, then returns to the
section list on phones; the close button always closes Settings.
In Providers, a working OAuth connection hides Sign in; it comes back if
the provider reports an error. Refresh models and the destructive disconnect
action are separate, and disconnecting asks for confirmation. In Devices,
Add device sits in the Signed in header when remote sign-in is available.
Other devices have a sign-out icon; Sign out all devices includes this browser
and asks for confirmation.
Settings › General deletes every settled conversation, after asking. Ctrl
replaces ⌘ off Apple platforms. Shortcuts pause while a dialog is open.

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

## Not yet

These need backend work first, so nothing for them is built:

- `+/−` line counts on changes
- ahead/behind, with push and pull
- voice mode (dictation over `/voice`)
