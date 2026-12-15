# Behavior

This page lists the rules that the owner relies on, by area. Layout and
styling live in the code. [Architecture](architecture.md) says which plugin
owns each part.

## Sidebar and search

- The sidebar loads 50 conversations at a time, newest activity first. It
  applies project filters before it pages.
- The selected conversation stays live, even when it's outside the loaded
  pages.
- Sidebar search covers the whole catalog in the selected project.
- The command palette searches titles and project names in every project. With
  an empty query, it shows recent conversations.
- The palette also searches messages. Opening a hit switches to the hit's
  branch, loads the history around it, and scrolls to it.
- The sidebar list runs only while a page follows it. After the last page
  stops following, the list starts again at the first page.
- A new conversation counts as working from the moment its row appears, so it
  never passes through Needs you while its worker starts.
- Settling the open conversation, by its row's button or the shortcut, opens
  the top conversation of Needs you, or a new conversation when Needs you is
  empty.

## Composer

- On desktop, Enter sends the message or accepts a suggestion. Shift+Enter
  adds a newline.
- On touch devices, Return always adds a newline. The send button sends.
- The context ring compares the branch's `contextTokens` with the model's
  `contextWindow`. It turns amber at 80%. It turns red past the compaction
  point, which is the window minus Durable's reserve of 16,384 tokens. With
  compaction off, it turns red at 95%.
- Pressing the ring shows the token count and the cost across all branches.
- The composer refuses a message longer than the server's limit of one
  million characters.
- `@` completion searches in the pi-env daemon, with no fallback. Without the
  daemon, it fails. It searches `node_modules`, caches, and app bundles only
  once the query names them, such as `@node_modules/`.
- While the daemon still walks the folder, the open menu asks again until the
  walk ends.

## Transcript and activity

- The label of streaming thinking and of a running tool shimmers. A parked
  tool shows a waiting icon. With reduced motion on, nothing shimmers.
- Codemode output soft-wraps. Wrapping changes neither the line numbers nor
  the copied text.

## Worktrees and Git branches

- The checkout picker offers Current checkout, the default, or New worktree.
  Alex creates the worktree on an `alex/<short>` branch when the first message
  is sent, not before.
- With Current checkout, the branch picker switches the project's checkout.
  With New worktree, the branch picker picks the worktree's base instead. The
  base defaults to the current branch, or to the commit when the checkout is
  detached.
- Picking a remote branch checks out the local branch of the same name.
- Changes that don't conflict carry over to the new branch. If Git refuses the
  switch, the picker stays open and shows Git's reason.
- The picker disables a branch that another worktree has checked out.
- The server refuses a switch while a conversation that works in that
  checkout, not in its own worktree, runs a turn.
- A conversation in a worktree shows its branch read-only.
- The composer reads Git state again when it gets focus, so a switch made in a
  terminal shows up.
- Deleting a conversation leaves its worktree. The owner removes it.
- A conversation started in another conversation's folder shares that
  folder's worktree. Its prompt says that another agent may work there.
- The owner can't remove a shared worktree while a conversation that uses it
  runs. After removal, the server refuses input to every conversation that
  used it.
- No conversation can share a scratch folder.
- Alex checks for missing folders every 10 seconds. Test fixtures can set a
  shorter interval.

## Files and Changes panels

- Before the first message, the panels show and can edit the selected
  project's checkout. They start no worker and create no worktree.
- Every tool round gives the folder a new revision, because a tool can change
  a file's text without changing its Git status. The panels then reload, and
  they skip the redraw when nothing changed.
- The owner can delete a file from its row menu in the Files tree, without a
  confirmation. Folders can't be deleted. On a touch screen every row shows
  its menu button, because a tap on a row opens the file.
- The Changes panel has a Staged list, shown only when something is staged,
  and a Changes list. A partly staged file appears in both lists.
- Stage, unstage, and discard work on one file or on a whole list.
- Discard doesn't ask first. It deletes untracked files and refuses
  conflicts.
- Alex sends paths to Git as literal pathspecs on stdin. Each folder runs one
  write at a time.
- If another Git process holds `index.lock`, the write fails with "Try again".
  Alex holds no lock longer than one Git command, so the owner can act while
  agents work.
- The commit box commits what's staged. When nothing is staged, it commits
  every change, labeled Commit all.
- Commit refuses while a staged path is outside the folder. Commit all refuses
  if something was staged after the button appeared.
- The panel lists at most 1,000 changes. When it cuts a list, the list's
  buttons say "shown".

## Review comments

- The owner comments on lines in a file or a diff, or cites them without a
  note.
- A comment follows its quoted lines when lines above them change. When the
  quoted lines are gone, the comment shows as outdated.
- The worker stores a conversation's comments, so they follow the owner
  between devices. A review stores its comments in its own worker.
- Comments made before the first message stay in the page, one list per
  project.
- Sending adds a `<review-comments>` block after the typed text. The
  transcript shows the block as a card. If the block was edited, the
  transcript shows plain text.
- When the server admits a message, it removes the comments that the message
  carried, except comments edited since. A retry repeats the cleanup.
- A refused first message puts its text and comments back.
- When a first message starts a new worktree, the composer warns about
  comments on uncommitted lines. The worktree starts from its base branch, so
  those lines aren't there.

## Reviews

- A review is a conversation with its own model. It works in the reviewed
  conversation's folder and shares that folder's worktree.
- A review can target uncommitted changes, one commit, an inclusive range of
  commits, or what the branch adds to a base branch. The last target includes
  uncommitted changes.
- A review covers only the folder, not the rest of the repository.
- The server pins the target's commits. It refuses a target with nothing to
  review.
- Alex writes the review prompt, with the rubric and the exact `git` commands,
  as the first message. Nothing restricts the reviewer, so the owner can ask
  it to fix findings.
- The owner starts a review with `/review`, the header's Reviews button, or
  the Changes panel. The arguments of `/review` fill in the dialog.
- The dialog defaults to uncommitted changes. If there are none, it defaults
  to the branch against its base, and then to the latest commit. It reuses the
  model of the last review.
- The dialog watches the folder while it's open.
- Starting a review opens it at once. If the server refuses the start, the
  dialog opens again as the owner left it, with the reason. Dismissing the
  dialog starts nothing.
- Report back asks the reviewer to call `report_review`. The report shows as a
  card in the reviewed conversation.

## Settings

- These actions ask for confirmation: disconnecting a provider, signing out
  all devices, and deleting every settled conversation.
- Signing out all devices includes the current browser.
- A working OAuth connection hides Sign in. Sign in comes back when the
  provider reports an error.
- Text size belongs to each device, so a phone and a computer can differ. It
  multiplies the browser's text size, or the iOS Text Size setting, and
  scales spacing with the text.
- Fields stay at 16px or larger on phones, at every text size, so iOS doesn't
  zoom in on focus.

## Skills, prompts, and context

Alex reads each kind of resource from these sources, in order:

- Skills come from the project's `.agents/skills/` folders up to the Git root,
  then `<ALEX_HOME>/skills/`, then `~/.agents/skills/`.
- Prompt templates come from the project's `.agents/prompts/`, then
  `<ALEX_HOME>/prompts/`.
- Context files come from `<ALEX_HOME>/AGENTS.md` and from the project's
  ancestor folders.

These rules apply to every source:

- When two skills or two templates have the same name, the earlier source
  wins.
- Scratch conversations use only the global sources.
- A worktree reads context files up to its own root. It then reads the files
  above the main repository's root, as the project folder would.
- Alex picks up changes within two seconds.

## Providers

- Alex reads the keys in `auth.json` literally. It doesn't run `!commands` or
  expand `$ENV` values.
- Alex reloads `auth.json` after an external edit. If the file is invalid,
  Alex keeps the last good credentials and refuses writes until the owner
  fixes it.
- Anthropic and OpenAI Codex OAuth show 5-hour and weekly usage limits on
  their Settings page. Other providers don't show limits.
- The Settings page refreshes usage every minute. The server shares
  short-lived reads across tabs and writes nothing to disk.

## MCP settings

- A server is a stdio command or a Streamable HTTP URL. Alex checks it with
  pi-mcp's `validateMcpServerConfig`.
- The owner can paste an `mcpServers` block from another MCP client.
- Alex keeps at most 100 servers. It checks that names are unique in the
  transaction that writes them.

## Voice

- Hands-free can start from the new-conversation composer. The first
  utterance starts the conversation, and the same microphone session
  continues there.
- While hands-free is on, a dock replaces the message box. Type instead turns
  hands-free off.
- In wake word mode, the default, only turns that start with "Alex" or "Hey
  Alex" count, or "Oye Álex" in Spanish. The page drops the name before
  sending.
- "Stop", "cancel", and "repeat" work in Spanish too: "para" or "detente",
  "cancela", and "repite".
- Recognition keeps its English hint. Cohere still writes Spanish as Spanish
  that way, and detection turned accented English into German.
- The dock captions an addressed utterance about once a second while the
  owner speaks. Saying the name while Alex speaks stops Alex at the first
  caption that carries it.
- A tap on Talk skips the name for one turn. A tap while Alex speaks stops
  Alex.
- In push to talk mode, the page sends the microphone only while the owner
  holds Talk. Otherwise it sends silence, so voice detection still ends each
  utterance.
- Hands-free messages don't carry review comments.
