# Plan: Branch tree

Status: approved by the owner, not implemented. `docs/architecture.md` describes
what Alex does now; where this plan disagrees, the architecture doc wins once
the work lands. How to build it, file by file:
[tree-implementation.md](tree-implementation.md).

pi's `/tree` for Alex: the owner returns to an earlier point of a conversation
and continues from there, and the line they leave stays reachable. Example:

```text
1 "add login"   2 answer   3 "use OAuth"   4 answer
pick 3 → continue after 2, the composer holds "use OAuth"
5 "add password reset"   → the model sees 1, 2, 5
```

References: pi's `packages/coding-agent/docs/sessions.md` and
`src/modes/interactive/components/tree-selector.ts`, p2's `docs/tree.md` and
`plugins/tree/worker.ts`, and Durable's spec §3.7 (forks) and example
`02-forks.ts`, all under `../pi/`.

## Model

- **A conversation holds branches.** The sidebar item stays one worker and one
  Durable store. Each branch is a Durable conversation in that store;
  conversation 1 is the original. The name "conversation" keeps meaning the
  sidebar item; "branch" is one line of history inside it; code that means
  Durable's record says "Durable conversation".
- **A branch is a Durable fork.** `tx.forkConversation(source, at)` shares the
  source's history through entry `at` without copying it. `pi.agent` forks as
  of the fork point; `pi.inbox`, `pi.usage`, and `pi.provider` start fresh.
  Durable needs no change.
- **One shared current branch.** It is where the next message goes, and every
  device follows it. It is stored in a new store-wide Durable doc
  `alex.branches` v1:

  ```ts
  { current: ConversationId,
    branches: { conversation: ConversationId; label: string | null; createdAt: number }[] }
  ```

  An absent doc reads as `{ current: 1, branches: [{ conversation: 1, label: null }] }`,
  so existing homes need no migration. A fork, its label, and the switch to it
  are one commit.
- **Conversation-wide metadata stays on conversation 1.** Title, model,
  thinking, and settled live in conversation 1's `alex.conversation` doc,
  whichever branch is current. The copies a fork makes (`fork: "current"`) are
  never read. Switching or branching applies the current model and thinking to
  the target branch's `pi.agent`, so an old fork point never brings back an old
  model.
- **Files never branch.** The folder is shared by every branch. Switching
  restores nothing and snapshots nothing; git is how the owner undoes work.
- **Only as general as branches need.** The refactor adds
  `currentConversation()`, not a registry of main, branch, and subagent
  conversations. Subagents extend it when they are designed.

## Behavior

- **pi's rules.** Picking one of the owner's messages continues just before it
  and puts its text in the composer, replacing whatever was there without
  asking. Picking an answer continues after it. Picking where the current
  branch already ends does nothing. Branches are never deleted.
- **Created at once, reused, and dropped when empty.** Picking a point creates
  the branch at once, as p2 does. Before forking, Alex looks for a branch that
  already ends exactly there, the current one first, and switches to it
  instead. A branch with no messages of its own is dropped from
  `alex.branches` when the owner leaves it. Its Durable record stays, unlisted.
- **Fork from the conversation that stores the entry**, not the one it was
  picked in: the same history, a shorter fork chain.
- **Before the first message** there is no entry to fork at: Alex creates a new
  ownerless conversation with the current model and thinking.
- **Not while running.** Every branch or switch is refused while the current
  branch has a run: `conversation_busy`, "Stop the conversation first". Only
  the current branch can run, so status, unread, and the worker's idle stop
  read the current branch.
- **Labels** are stored when a branch is created: the first line, at most 200
  characters, of the picked message. Conversation 1's label is null and shows
  the conversation title. No renaming yet.

## Interface

Every action is an icon without text, with an `aria-label` and a tooltip.

- **Edit** (pencil) on the owner's messages: on hover and keyboard focus,
  always on touch devices.
- **Branch from here** (`GitBranchPlus`, because plain `GitBranch` already
  marks the project's git branch in the composer footer) beside Copy, on each
  turn's final answer only: an assistant message with text and no tool calls.
  Branching mid-turn would cut a tool call from its result. Hidden on
  the current branch's last answer, where it would do nothing. It continues
  after the whole turn, tool results included.
- **`/tree`** is a built-in command in the composer's `/` menu, listed before
  templates and skills, and runs in the page instead of being sent. The command
  palette has the same entry, "Branch tree". It works with a single branch.
- **The tree picker** opens over the composer: a popover on desktops (at most
  about 60% of the window's height, scrolling inside) and a bottom sheet on
  phones. The transcript stays visible behind it.
  - It loads when it opens; there are no live updates. It opens during a run
    too, but a pick then shows "Stop the conversation first" and the picker
    stays open.
  - Nodes are the owner's messages and answers with text, one line each. Tool
    calls, compaction summaries, and resets are left out. The current path is
    highlighted and each branch's label shows where it splits off.
  - Keys: the selection starts at the current position. ↑↓ moves one node,
    ←→ jumps to the previous or next branch point, Home and End go to the
    ends, Enter picks with pi's rules and returns focus to the composer, and
    Escape closes and returns focus to the composer. It uses the `tree` role
    with `aria-selected`.
  - Moving the selection doesn't scroll the transcript.
- **Branches** icon in the conversation header, with a count badge, from two
  branches on. It opens the same picker. The sidebar is unchanged: one row per
  conversation.
- **Cancel bar.** After any pick that changes the branch, from the message
  icons or the tree, a bar above the composer shows "Branched from ‹label›"
  with a ✕. The ✕ switches back to the previous branch (dropping the left
  branch if it is empty) and leaves the composer alone. The bar goes away once
  a message is sent. Its state lives only in the page's history entry, so a
  reload or another device shows no bar; the tree gets back.

## Other areas

- **Search** indexes each branch's own entries (IDs above its fork point).
  Opening a hit in another branch switches to that branch and scrolls to the
  message, refused while a run is going. `SCHEMA_VERSION` goes to 2, so the
  index rebuilds.
- **Composer figures:** cost is the whole conversation's spend, Durable's
  `usage()` total over every branch. Context is the current branch's.
- **Draft:** belongs to the conversation, not to a branch. Switching keeps it.
- **Titles** are still generated from conversation 1.

## Stored data

- New: Durable doc `alex.branches` v1, store-wide. An absent doc is
  conversation 1 alone. Add it to the inventory in `docs/storage.md`.
- Changed: `server/search.sqlite` `SCHEMA_VERSION` 1 → 2 (derived data, it
  resets).
- Unchanged: `alex.conversation`, `alex.draft`, the catalog table, and every
  entry kind.

## Not in the first version

Branch summaries of the branch left, Regenerate, sending in a new branch,
renaming or deleting branches, runs that keep going in a branch left behind,
filters and folding in the tree, a transcript preview while moving the
selection, and a dedicated shortcut.

## Commits

1. `refactor(worker): use the current branch instead of the root`. Adds the
   `alex.branches` doc and `currentConversation()`, and moves chat, status,
   search, and titles off `ROOT_CONVERSATION_ID`. No visible change; the
   existing tests prove it.
2. `feat(tree): branches in the chat plugin`. Tree, navigate, and select;
   reuse and empty-branch drops; the model applied on switch; cost over every
   branch; search over every branch. Updates `docs/architecture.md` and
   `docs/storage.md`.
3. `feat(web): edit, branch from here, and the /tree picker`.

Backend tests go in `apps/backend/test/tree/` with the faux provider and
temporary homes: an absent `alex.branches` doc, navigate and select, reuse,
dropped empty branches, refusal while running, the model on switch, and search
hits in another branch. Web tests sit beside the picker and the Cancel bar.
