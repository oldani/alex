# Behavior

What the owner sees and does in Alex, by area.
[Architecture](architecture.md) says which process and plugin own each part.

## Sidebar and search

The sidebar loads 50 conversations at a time, newest activity first.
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

## Composer

On touch-first devices, Return inserts a newline even
when suggestions are open; use the send button to submit. On desktop, Enter
sends (or accepts a suggestion), and Shift+Enter inserts a newline.
The suggestion menu matches the width of the composer box and
opens just above it when there is room. Suggestion rows are compact on touch
screens. Slash suggestions show the command, template, or skill name, its
argument hint (if any), and its description on one line. Long text truncates
rather than wrapping.

A ring in the conversation composer's footer fills with the current
branch's context (`Transcript`'s `contextTokens` against the chosen model's
`contextWindow`): blue, amber from 80%, red past the compaction point (the
window minus Durable's 16,384-token reserve) or, with compaction off, from
95%. Its tooltip gives the percentage and the tokens left until compaction or
the limit; pressing it opens the tokens against the window and what the
conversation has cost over every branch.

## Transcript and activity

The current streaming thinking block and running tool calls have
shimmering labels. The shimmer stops when thinking gives way to another
response part or the response commits, and when a tool stops running. Parked
tools show a waiting icon instead. With reduced motion, the labels stay still.
In the activity panel, Codemode scripts, output, and errors soft-wrap,
including live output and errors from the script's tool calls. Wrapping
preserves source line numbers and does not change copied text.

## Worktrees and the Git branch picker

Below the new-conversation composer, the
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

## Files and Changes panels

Before the first message, the Files and Changes panels preview the selected
project's existing checkout, and can change it, without starting a worker or
creating a worktree. Once the conversation starts, the panels use its own folder.
The Files tree icon and the Changes button in the top bar open
separate panels. Each panel shows its own title instead of a tab switcher.
The Files tree uses Pierre's colored file-type icons. Files can be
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

## Review comments

The owner comments on lines of a file or diff in the panel,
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

## Reviews

The review conversation has its own model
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

The owner starts a review with `/review` (its arguments, such as
`commit <ref>` or `range <from>..<to>`, fill in the dialog), the header's
Reviews button, or the Changes panel's Review buttons for uncommitted changes
and for a commit. The dialog is a bottom sheet on phones. It picks the target
in steps that keep what was chosen, defaults to uncommitted changes, then the
branch against its base, then the latest commit, and starts with the model of
the last review the page started. While it is open, it watches the folder, so
edits made outside the agent's tool rounds count. Starting goes through
`createStart` in `apps/web/src/data/start.ts` and opens the review at once; a refused start returns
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

## MCP settings

The owner configures servers in Settings → MCP servers : a command that
speaks MCP over stdio, or a Streamable HTTP URL. They're stored in the
`alex.mcp-data` table, checked with pi-mcp's `validateMcpServerConfig`, and can
be pasted as an `mcpServers` block from another MCP client. Alex keeps at most
100 servers; names are checked in the transaction that writes them.

## Provider usage

A signed-in provider's page in Settings lists a Usage limits group
above its models: a progress bar, the percentage left, and the reset time (when
available) for the 5-hour and weekly limits. An owner-only provider method
reads the connected account's usage windows by provider; each integration
parses its own response. Anthropic and OpenAI Codex OAuth report usage; other
connections omit the group. The visible page refreshes once a minute, and the
server shares short-lived reads across tabs without storing usage on disk.

## Voice

Hands-free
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
ends each utterance. Hands-free sends
don't carry review comments.
