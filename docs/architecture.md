# Architecture

Alex runs a coding agent on the owner's computer and serves a React web app.
The server owns shared state. Each active conversation runs in a separate
worker process, so the sidebar and search can read data without starting an
agent. The sidebar loads 50 conversations at a time, newest activity first.
Project filters apply before pagination. Loaded rows stay live as activity
reorders them, and the selected conversation has its own catalog watch even
when it is outside the loaded pages. Pending title and status edits apply to
both views by conversation ID. Sidebar search covers the whole catalog in
the selected project scope. The command palette searches conversation
titles and project names across all projects, independent of the sidebar,
and shows recent conversations when its query is empty. Search reads only
catalog summaries and applies project scope before reading rows. It keeps
case-insensitive substring matching for titles and project names. The sidebar's
list runs only while a page follows it: when the last follower leaves, the loaded
pages are dropped, and following again starts at the first page.

## The server routes requests and owns shared state

The browser opens one cookie-authenticated Chord WebSocket at `/chord`.
[`server.ts`](../apps/backend/src/server.ts) routes conversation contracts to
their workers over IPC. The server keeps the catalog, projects, and settings in
`server/store.sqlite`. The `search` plugin reads `server/search.sqlite`, which
it can rebuild from worker history.

Owner-only views use a separate `owner:<device>` principal for each browser.
Chord revokes views by principal, so signing out one device leaves the other
devices connected. Worker reports take their conversation ID and generation
from the worker principal. The server ignores reports from older generations.

## Workers own conversations and runs

Each worker has a Chord store at `workers/conversation/<id>/store.sqlite`.
Durable uses that store for conversation history and runs. The worker waits
for `HarnessConfig` and loads its plugins before it resumes Durable, so
replay can find the tools and providers it needs. An idle worker can exit
without losing conversation state. Chord closes the worker link and settles
queued server-store commits before publishing a worker exit.

The [`chat` plugin](../apps/backend/plugins/chat) exposes conversation-wide
state through `Chat` and branch history through `Transcript`. The browser
outbox retries `Chat.send` with the same request ID, so a dropped reply does
not admit the message twice. The worker stores the draft so it follows the
owner between devices. On touch-first devices, Return inserts a newline even
when suggestions are open; use the send button to submit. On desktop, Enter
sends (or accepts a suggestion), and Shift+Enter inserts a newline.
In web2, the suggestion menu matches the width of the composer box and
opens just above it when there is room. Suggestion rows are compact on touch
screens. Slash suggestions show the command, template, or skill name, its
argument hint (if any), and its description on one line. Long text truncates
rather than wrapping.
In web2, the current streaming thinking block and running tool calls have
shimmering labels. The shimmer stops when thinking gives way to another
response part or the response commits, and when a tool stops running. Parked
tools show a waiting icon instead. With reduced motion, the labels stay still.
In web2's activity panel, Codemode scripts, output, and errors soft-wrap,
including live output and errors from the script's tool calls. Wrapping
preserves source line numbers and does not change copied text.
In web2, a ring in the conversation composer's footer fills with the current
branch's context (`Transcript`'s `contextTokens` against the chosen model's
`contextWindow`): blue, amber from 80%, red past the compaction point (the
window minus Durable's 16,384-token reserve) or, with compaction off, from
95%. Its tooltip gives the percentage and the tokens left until compaction or
the limit; pressing it opens the tokens against the window and what the
conversation has cost over every branch.

`alex.branches` records the branches and which one receives the next message.
Conversation 1 holds the shared metadata in `alex.conversation`, even when
another branch is current. A branch switch changes the transcript and the
context for the next turn. It does not change files. Every branch shares the
conversation's `cwd`.

The [`worktrees` plugin](../apps/backend/plugins/worktrees) gives a
conversation its own Git checkout. Below the new-conversation composer, the
checkout picker sits at the left of the footer row, with the Git branch picker
at the far right. Both controls keep their muted text color and underline on
hover rather than filling their background. The checkout picker offers Current
checkout (the default) and New worktree, nothing more. With the current
checkout, the Git branch picker switches the project's checkout; with New
worktree, it picks the worktree's base instead and leaves the checkout alone.
The base defaults to the Git branch the checkout is on (its commit when
detached) and follows a switch until the owner picks one. The picker shows the
generated `alex/<short>` branch name, and creates the worktree only when the
first message is sent.

The Git branch picker lists local and remote Git branches. Picking a remote one
checks out its local namesake, which tracks it when new. A switch carries
changes that don't conflict; Git refuses the rest, and the picker stays open
with the reason. A branch another worktree has checked out is disabled.
Switching runs on the server in the project folder's write queue, and is
refused while any conversation working in that checkout (not in its own
worktree) runs a turn. An open conversation in the project folder switches
the same way; one in a worktree shows its Git branch read-only, since a
worktree stays on its own branch. The composer reads the folder's Git state
again when it gains focus, so a switch made in a terminal shows up.
Deleting the conversation leaves the
worktree for the owner to remove. Another conversation can start in a
conversation's folder, and then shares its worktree (and git branch) when it
has one: its input is refused once the worktree is removed, and while it runs,
the worktree can't be removed. A conversation in that conversation's folder
(a review of a review) shares the same worktree. Its prompt says another agent
may be working in the folder. A scratch conversation's folder can't be shared.
Projects and worktrees check for missing folders every 10 seconds by default;
server fixtures can set a shorter interval.

The `files` plugin reads Git state. It writes to the folder or `.git` only
when the owner acts in the panel, never during an agent's tool rounds. Before
the first message, the Files and Changes panels preview the selected project's
existing checkout, and can change it, without starting a worker or creating a
worktree. The server keeps one watcher per project for every preview of it.
Once the conversation starts, the panels use its own folder.
In web2, the Files tree icon and the Changes button in the top bar open
separate panels. Each panel shows its own title instead of a tab switcher.
The Files tree in both web apps uses Pierre's colored file-type icons. Files can be
deleted from their row menu in the Files tree, not from the open file's
header. Folders can't be deleted. Every tool round (and every watched edit)
gives the folder a new revision, since a tool may change a file's text without
changing its Git status. The panel then loads what it shows again, and an answer
that matches the one shown is dropped, so a round that touched nothing redraws
nothing.

The Changes panel lists staged changes (HEAD to the index) in a Staged list,
shown only while something is staged, and everything else in a Changes list.
Both are flat lists, like VS Code's Source Control view. A file with both
parts appears in both. Icon buttons on each row (shown on hover, always on
touch), on each list's header, and on an open diff stage, unstage, or discard
one file or a whole list. Paths go to Git
as literal pathspecs on stdin, and each folder object runs one write at a time.
Discard puts unstaged changes back to the index at once, without asking; it
deletes untracked files and refuses conflicts.
The one-line commit box above the lists (Enter commits) commits what is staged, or every change in the
folder when nothing is (Commit all). It refuses while any staged path is
outside the folder (a staged rename into it counts its outside deletion), and
Commit all refuses once something was staged after it was offered. The panel
lists at most 1,000 changes; an uncapped staged count picks Commit or Commit
all, and list buttons say "shown" when the list is cut. Another Git process holding `index.lock` makes a write fail with "Try again";
nothing is locked for longer than one Git command, so the owner can act while
agents work in the same checkout.

Review comments: the owner comments on lines of a file or diff in the panel,
or cites them without a note. A conversation's comments are stored in its
worker (in a review conversation, the review's) and follow the owner between
devices. A preview's stay in the page, one list per project, like the
new-conversation text. A comment keeps the lines it quotes, so it follows them
when lines above change, and shows as outdated when they are gone. The
composer lists the comments the next message carries; sending puts them in a
`<review-comments>` block after the typed text, which the transcript shows as
a card, or as plain text if the block isn't exactly what the composer writes.
`Chat.send` carries the typed text, which clears the shared draft, and each
comment's ID and text: once the message is admitted, a comment still holding
that text is removed, also when a retry arrives, so a cleanup lost to a stop is
done then and a comment edited since stays. A first message removes only the
preview comments it carried. The composer refuses a message over the server's
million-character limit and says how much to remove. A refused first message
puts its text and comments back on the new-conversation page. When the first
message starts a new worktree, the composer notes comments on uncommitted
lines: the worktree starts from its base branch without them.

## Plugins define features and contracts

Each feature lives in `apps/backend/plugins/<feature>/`. Its `contract.ts`
defines the API. Its `server.ts` and `worker.ts` facets run on the hosts that
own the feature's state. A plugin can have either facet or both.

A contract that owners and workers share grants each audience its members
through `owner` and `worker` ticks, admitted by principal (`grantBy`); the
factory returns every member, with `notGranted` for the ones its principal never
gets, and callers narrow references with `granted` or `expectGranted`. An
owner-only contract has no ticks: its factory checks the principal.

Chord builds the facets with esbuild. Plugins use `@alex/app/v1` and declared
host packages instead of importing each other's code. Code that several
plugins need, such as the Git helpers, lives in `@alex/app/v1/node`. Changing
it restarts the server instead of reloading a plugin. Workers read
`HarnessConfig` and `Extensions` at each use, so a new turn can use updated
settings without a restart.

## Alex updates itself

Saving a file does not apply a change. Only conversations in the running
checkout get `apply_changes`, and the tool applies the whole checkout,
including edits from other conversations. A separate worktree does not get
the tool.

[`updates.ts`](../apps/backend/src/hosts/updates.ts) builds changed plugins,
runs `npm run typecheck`, and stages a new web build if needed before it
changes what runs. It publishes web assets before `index.html`, then reloads
changed plugins or asks the supervisor to restart the server if base code
changed. A plugin that fails to load keeps its old code on that host.

Open pages reload when `Developer.webBuild` changes. On restart, the server
starts the workers that were starting or running, and Durable resumes their
runs. An interrupted tool call can replay only if the tool is replay safe.
See [Change Alex with Alex](operations.md#change-alex-with-alex) for the
workflow.

## Owner access is full access

An owner can run tools on the host. Alex is not a multi-user sandbox. It
listens on loopback and supports remote access through an HTTPS proxy.
Chord checks requests against the allowed hosts, and data routes deny access
by default.

`auth.json` is the only source of provider credentials. Workers use the
credentials locally to call providers, but credentials do not cross Chord
links to browsers. Only writes lock: `FileCredentials.modify` holds the
cross-process lock through OAuth refresh so two workers cannot refresh the
same token at once. Writers replace the file with an atomic rename, so
readers see a complete file without locking. Provider refresh warnings are tied
to the OAuth tokens that failed, rather than the provider forever. Reloading
changed credentials (including a successful refresh by a worker) clears the
warning; a metadata-only auth check with unchanged tokens does not. A dead writer's lock expires
after five seconds; other writers can wait up to 30 seconds for a live one.

The composer shows provider-reported usage below the context stats for the
selected model. The 5-hour limit shows a progress bar and the percentage
remaining inline. Selecting it opens a popover with progress bars and reset
times (when available) for both the 5-hour and weekly limits. If only the weekly limit is
available, a Usage details button opens the popover. An owner-only provider
method reads the connected account's usage windows; each integration parses its
own response. The Anthropic and OpenAI Codex OAuth integrations report account-wide windows,
so models on the same account show the same limits. Unsupported connections
omit the row. A visible composer refreshes once a minute, and the server
shares short-lived reads across tabs without storing usage on disk.

## MCP servers

The [`mcp` plugin](../apps/backend/plugins/mcp) connects conversations to
Model Context Protocol servers through `@earendil-works/pi-mcp`, as p2 does.
The owner configures servers in Settings → MCP servers (web2): a command that
speaks MCP over stdio, or a Streamable HTTP URL. They're stored in the
`alex.mcp-data` table, checked with pi-mcp's `validateMcpServerConfig`, and can
be pasted as an `mcpServers` block from another MCP client. Alex keeps at most
100 servers; names are checked in the transaction that writes them.

One supervisor on the server owns every MCP process and connection; workers
never start a server or hold a credential. An instance is one process or
connection, identified by a hash of its server, its owner and its
configuration. A command runs once per conversation, started in the
conversation's folder (also its MCP root), unless it's shared: then one process,
started in the home folder, serves every conversation and runs while the server
is on. A URL is shared by default. Editing a server replaces its instances, and
turning it off stops them; editing only its description updates what running
instances show without a restart. A crashed or dropped instance reconnects with
backoff (1 s doubling to 60 s), keeping its tools listed meanwhile.

A conversation's worker leases its folder through its `Mcp` view; the lease
starts the instances it uses. Each call names the worker's generation and
incarnation: a newer generation takes the lease over, and an older one's calls
are refused. The view lingers 30 seconds after its worker lets go of it, then
its lease ends and its own processes stop. A first message waits up to 15
seconds for the conversation's servers to list their tools.

Tools are reachable only from code mode (`callers: ["tools"]`): each server is
a code mode namespace, `mcp__<server>`, described by its configured
description or the first line of its instructions, and scripts find its
tools, named `mcp__<server>__<tool>`, with `searchTools()`. An interrupted call
isn't repeated after a restart. Each tool is bound to the instance that listed
it: once an edit replaces that instance, its calls are refused rather than sent
to the new one.

Secrets stay on the server. The owner's view lists environment variables and
headers by key; an edit that leaves a value empty keeps the stored one, except
a header whose server moved to another origin, which must be entered again. An
HTTP server without an `Authorization` header signs in with OAuth when it
answers 401: from a loopback page, the browser returns to a loopback callback;
from another allowed origin, to that origin's `/mcp/callback`. Pasting the
final redirect URL always works. Sign-in works from the saved configuration,
also for a server that's off or not running. Tokens live in the `oauth_tokens`
table; sign-in flows live in memory. Signing out, removing or editing a server
fences its credentials: an exchange or refresh still running saves nothing.

## Reviews

The [`reviews` plugin](../apps/backend/plugins/reviews) lets a new conversation
review another conversation's work. The review conversation has its own model
and works in the reviewed conversation's folder, sharing its worktree when it
has one. It reviews uncommitted changes, one commit, an inclusive range of
commits, or what the branch adds to a base branch (uncommitted changes
included). Like the Changes panel, a review covers only that folder, which is
the whole repository when the folder is its root. The server resolves the
target there and pins its commits, so later commits don't move it, and refuses
a target with nothing to review in the folder.
It writes the review prompt, the owner's rubric with the exact `git` commands,
which becomes the conversation's first message. Nothing restricts the reviewer:
the owner can ask it to fix findings in the same conversation.

Only review conversations get the `report_review` tool. It sends the report
(open and fixed findings) to the reviewed conversation as a message, which
starts a turn there, or runs after its current turn. The server admits and
counts each tool call's report once, so a replay after a restart sends
nothing twice. A review row counts only when the start that wrote it also
created its conversation, so a refused start never turns another conversation
into a review.

The owner starts a review with `/review` (its arguments, such as
`commit <ref>` or `range <from>..<to>`, fill in the dialog), the header's
Reviews button, or the Changes panel's Review buttons for uncommitted changes
and for a commit. The dialog is a bottom sheet on phones. It picks the target
in steps that keep what was chosen, defaults to uncommitted changes, then the
branch against its base, then the latest commit, and starts with the model of
the last review the page started. While it is open, it watches the folder, so
edits made outside the agent's tool rounds count. Starting goes through
`conversation-start.ts` and opens the review at once; a refused start returns
to the reviewed conversation with the dialog as the owner left it (target,
instructions, model, and auto-report) and the reason. A dismissed dialog
starts nothing, even if its preparation answers later. The review shows a
bar with its target, a link back, and Report back, which asks the reviewer to
call `report_review`; it also shows the reviewed conversation's worktree chip.
Its first message shows only the heading and the owner's instructions, with the
whole prompt behind Show prompt. In the reviewed conversation, a report is a
card (collapsed on phones), and the Reviews button lists its reviews. On a
phone, that button appears only once there is a review, to keep the header
from overflowing.

## Artifacts

The [`artifacts` plugin](../apps/backend/plugins/artifacts) stores each
version as an immutable snapshot in the worker. HTML previews run in sandboxed
frames with an opaque origin. The sandbox keeps preview code away from the
app's DOM and session, but it does not block outbound HTTPS requests.

## Voice runs in a local helper

The [`voice` plugin](../apps/backend/plugins/voice) streams audio between the
browser and a macOS helper. A separate process lets Alex reclaim the model
memory when the helper exits and keeps a Core ML crash from taking down the
server. Only submitted transcriptions become conversation history. Hands-free
can start in the new-conversation composer; the first submitted utterance
starts the conversation and the same microphone session continues there.

While hands-free is on, a dock replaces the message box: large captions of
what the owner said and what Alex is saying, one Talk button, the listening
mode, and Type instead, which turns hands-free off. There are two listening
modes, saved in the browser. With the wake word (the default), only turns
that start with "Alex" or "Hey Alex" count; the page drops the name before
sending, and other speech neither sends nor interrupts Alex's spoken answer.
A tap on Talk skips the name for one turn, and a tap while Alex speaks stops
it. With push to talk, the page sends the microphone only while the owner
holds Talk and sends silence otherwise, so the helper's voice detection still
ends each utterance. web2 has the same dock and button; its hands-free sends, like web's,
don't carry review comments.

## Tests run real processes

Most backend tests in `apps/backend/test/` run the server and conversation
workers with pi-ai's faux provider. Fixture answers are short and immediate
by default. Tests that need a run to stay busy gate selected answers on a
release file shared with the worker process. The explicit rollout test also
waits for the provider to reach the gate, then checks that the new code
runs in the same worker without interrupting the answer. Backend tests
default to a 15-second timeout; the all-facets build has its own limit. Run
`npm run test:times -w @alex/backend` to time each file in isolation.
Web tests sit beside the code they cover, focusing on logic and behaviors
such as keyboard selection, destructive confirmation, and keeping state.
There is no separate browser end-to-end suite: the backend already
exercises the real server and workers, and web tests exercise the client
behaviors at their own boundaries.

[Storage](storage.md) lists persisted data and migration rules.
[Configuration](configuration.md) lists runtime settings and files in
`ALEX_HOME`.
