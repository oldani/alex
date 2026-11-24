# Agent review: a reviewer conversation that reports back

When an agent finishes some work, the owner starts a **review**: a new conversation, with its own model, that
reviews a diff of the parent conversation's folder, starting from a review prompt as its first message. The owner
can discuss the findings with the reviewer, ask it to fix some of them, and then **report back**: the reviewer sends its findings (open and fixed) to the parent
conversation as a message, and the parent's agent addresses the open ones.

Targets: uncommitted changes, one commit, an inclusive commit range, and a branch against its base. It works in
the project folder and in a conversation's worktree: a review of a worktree conversation works in that same
worktree, on the same git branch.

This ports the owner's pi extension `oh-my-pi/extensions/review` (`/review`, `/end-review`) to Alex. The table
maps the pi workflow to Alex:

| pi (`extensions/review/index.ts`)                     | Alex                                                                          |
| ----------------------------------------------------- | ----------------------------------------------------------------------------- |
| `/review` preset menu and pickers                     | `/review` command and the **Review** dialog                                   |
| Empty branch, or current session                      | A new conversation in the parent's folder (no current-session mode)           |
| Review model and thinking picker, restored afterwards | The review conversation's own model and thinking; nothing to restore          |
| `QUALITY_REVIEW_RUBRIC` + target prompt               | The review conversation's first message, built by the server from the target  |
| Custom instructions for this review only              | Appended to that first message                                                |
| `/end-review` return and summarize, or return and fix | **Report back**: `report_review` sends the findings to the parent, which acts |
| `review-session` custom entries                       | A `reviews` row on the server                                                 |
| PR and folder reviews                                 | Out of scope (see [Out of scope](#out-of-scope))                              |

This plan is written for an agent that implements it. Follow the phases in order, one commit per phase. Read
`AGENTS.md`, `docs/architecture.md`, and `docs/storage.md` first, and follow the
[commit checklist](#commit-checklist) for every commit.

## Decisions

### Made with the owner

Don't reopen these without asking.

- **A review is a separate conversation, not a branch.** A branch shares the parent's run, so the parent couldn't
  keep working, switching branches hides the work being reviewed, and Alex's model is conversation-wide, so a
  review model would need pi's swap-and-restore logic. A conversation has its own worker, model, sidebar row, and
  transcript, and can run while the parent runs.
- **The reviewer works in the parent's folder, not in a copy.** It sees exactly what the parent made, including
  uncommitted changes and the worktree's untracked files. When the parent has a worktree, the review uses **that
  same worktree** (same folder, same git branch); it never gets a worktree of its own. The owner is told when the
  parent is still working.
- **No modes and no restrictions.** The review prompt, sent as the conversation's first message, is what makes it
  a review. Nothing stops the reviewer from editing files: the owner can ask it to fix findings in the same
  conversation. Its report lists **Open** and **Fixed** findings, so the parent knows what is left and what
  changed under it.
- **Reporting back starts a turn in the parent** with the report as a message. If the parent is working, the
  message runs right after its current turn (`whenBusy: "followUp"`). Optionally the reviewer reports by itself
  when its review is done (a switch when the review starts, off by default; it only changes the prompt).
- **Starting a review opens the review conversation.** Its header links back to the parent, and the parent's
  header lists its reviews.
- **Everything works on a phone.** Starting a review, following it, reporting back, and reading the report all
  work on a touch screen with the on-screen keyboard. See [Mobile](#mobile).

- **Branch against base is a target too**, besides uncommitted, commit, and range. It reviews everything the
  conversation's git branch adds to its base, like a pull request: the commits since the merge base plus
  uncommitted changes (`git diff $(git merge-base HEAD <base>)`). In a worktree on `alex/<short>` made from
  `main`, that is all the conversation's work since it started.

## What exists today

Read these before you start:

- `plugins/conversations/server.ts`: `Catalog.create` makes the row (`cwd`, `projectId`, `scratch`), optionally
  through `WorktreeData.create`, then sends the first message through `Chat` as the server.
- `plugins/chat/worker.ts`: `Chat` serves every method to a `server` principal, so the server can send to any
  conversation. `send` is idempotent by `requestId` and accepts `whenBusy: "followUp"`.
- `plugins/worktrees/server.ts` and `worker.ts`: worktree rows keyed by conversation ID; the worker's input gate
  calls `Worktrees.admit` with **its own** conversation ID; `remove` refuses while that conversation is `busy`;
  `worktreeOf(home, cwd)` reads the worktree's ID, branch, and main checkout from the folder; `worktreeSection`.
- `plugins/developer/worker.ts` and `tool.ts`: a worker facet that contributes an extension (here, a tool) only
  to some conversations, decided in `self.open`. Copy this pattern.
- `plugins/files/contract.ts`: `ConversationFiles` state `repo` and `changes`, and `log` for commits.
- `plugins/projects/contract.ts`: `ProjectData.branches` (local and remote branches) for the base picker.
- `apps/web/src/features/composer/commands.ts` (`BUILT_IN` page commands, today only `tree`),
  `components/composer-input.tsx` (`onCommand`), `components/conversation-header.tsx`,
  `components/model-thinking-picker.tsx`, `features/composer/conversation-start.ts`.
- pi-durable 1.6.0: `ToolExecutionApi.callId` (`dist/harness/types.d.ts`) is stable across a replay, and
  `defineTool({ replay: "safe" })`.
- Tests: `apps/backend/test/worktrees/conversations.test.ts`, `#support/workers.ts` (faux responses with
  `fauxToolCall`), `#support/git.ts`.

Facts the plan relies on:

- A conversation's folder never changes after its row is written. Every branch shares it.
- Deleting a conversation with `scratch: true` deletes its folder. A conversation that shares another's folder
  must have `scratch: false`.
- The worker loads its plugins before Durable resumes, so a tool contributed in `self.open` exists for a replay
  after a restart. Verify this for the review extension with the restart test in Phase 2.

## Code layout

New plugin `apps/backend/plugins/reviews/`:

| File          | Contents                                                                                          |
| ------------- | ------------------------------------------------------------------------------------------------- |
| `contract.ts` | Schemas, `ReviewData` (server local), `Reviews` (owner and worker variants), `ConversationReview` |
| `storage.ts`  | The `reviews` table                                                                               |
| `git.ts`      | Target resolution: validate refs, pin SHAs, check there is something to review                    |
| `prompt.ts`   | Pure: the rubric, the first message for a target, the report message for the parent               |
| `server.ts`   | `ReviewData`, `Reviews`, `ConversationReview`, `ConversationReviews`                              |
| `worker.ts`   | The `report_review` tool, contributed only to review conversations                                |

Web, in `apps/web/src/features/reviews/`: `review-dialog.tsx`, `review-args.ts` (+ test), `targets.ts` (+ test),
`use-reviews.ts`, `review-bar.tsx`, `report-card.tsx`.

---

## Phase 1: Start a conversation in another conversation's folder

Foundation only. No visible feature yet.

### Backend

`plugins/conversations/contract.ts`, `createSchema` gains:

```ts
/** Works in conversation `conversation`'s folder (its worktree, if it has one). Excludes `worktree`. */
checkout: opt(obj({ conversation: idSchema })),
```

Bump `Catalog` 2→3 and `Conversations` 2→3 (wire versions; nothing stored changes).

`plugins/conversations/server.ts`, `createOnce`, before the worktree branch:

- `checkout` with `worktree` → `invalid("args", "Choose a worktree or a checkout, not both")`.
- Read the parent row (`conversation_not_found` if missing). `input.projectId` must equal the parent's
  `projectId`, else `invalid("args", "The checkout belongs to another project")`. A scratch parent →
  `invalid("args", "A scratch conversation's folder can't be shared")`.
- `cwd = parent.cwd`, `scratch: false`. If the folder is gone → `domainError("project_missing", …)`.
- If the parent works in a worktree, call `worktrees.share({ worktree: parent.id, conversation: id }, …)` before
  the row is written. It refuses a removed worktree with `worktree_removed`. On a refusal before admission, call
  `worktrees.unshare({ conversation: id })` in the same place that calls `rollback`.

`plugins/worktrees/server.ts`:

- New table in `WorktreeData`:

  ```ts
  /** Conversations that work in another conversation's worktree (reviews). */
  const Users = defineTable("worktree_users", {
    version: 1,
    columns: { conversation: str(), worktree: str(), createdAt: int() },
    key: ["conversation"],
    indexes: { by_worktree: ["worktree"] },
  });
  ```

- `WorktreeData` gains `share` and `unshare` (server only, not in the owner variant). `share` is idempotent for
  the same pair and refuses a different worktree for the same conversation.
- `worktreeOf(conversation)`: its own row, else its `Users` row's worktree. Use it in `admit` and `endAdmission`.
- **Leases are keyed by worktree**, not by conversation: store `lease → worktree` so `endAdmission` finds it.
- `busy(worktreeId)`: the owner conversation, or any user, is `working` in `StatusStore`, or the worktree holds a
  lease. `remove` refuses a worktree whose reviewer is running.
- Deleting a conversation leaves its `Users` row; it is harmless (no status, no lease). `onLive` deletes `Users`
  rows whose worktree row is gone.

`plugins/worktrees/worker.ts`: `worktreeOf(home, cwd)` already returns the folder's ID. When it differs from
`worker.init.conversation`, use a shared section instead of `worktreeSection`:

```ts
export function sharedWorktreeSection(
  cwd: string,
  branch: string,
  main: string,
) {
  return `This conversation works in another conversation's git worktree at \`${cwd}\`, on git branch \`${branch}\`. The project's main checkout is at \`${main}\`. Another agent may be working in this folder. Don't switch git branches in this worktree.`;
}
```

### Tests

Done in `apps/backend/test/worktrees/conversations.test.ts`, test
`"worktrees: subfolders, the project folder by default, rollback, a busy conversation, and sharing"`:

- A conversation with `checkout: { conversation: <worktree conversation> }` gets the worktree's `cwd` and the
  shared prompt section.
- While only the sharer is working (faux gate), `Worktrees.remove` of the parent's worktree → `worktree_busy`.
- After removal, a send to the sharer → `worktree_removed`.
- A scratch parent and a mismatched project are refused with `invalid`. (Deleting a sharer can't remove the
  folder: a sharer is never a scratch conversation.)

### Docs

- `docs/architecture.md`, the worktrees paragraph: a conversation can work in another conversation's folder (used
  by reviews); it shares the worktree's admission and blocks its removal while it runs.
- `docs/storage.md`: add `` `alex.worktree-data` table `worktree_users` (v1) ``.

Commit message: "Stored data: adds table `worktree_users` v1 (new, empty); no existing data changes."

**Commit:** `feat(conversations): start a conversation in another conversation's folder`

---

## Phase 2: The reviews plugin

### Contract (`plugins/reviews/contract.ts`)

```ts
const sha = str({ pattern: "^[0-9a-f]{40}([0-9a-f]{24})?$" });
/** A ref as the owner typed it. Git validates it; it can't start with "-" or hold whitespace. */
const ref = str({ min: 1, max: 200, pattern: "^[^-\\s][^\\s]*$" });
export const targetInput = union([
  obj({ kind: lit("uncommitted") }),
  obj({ kind: lit("commit"), ref }),
  /** Inclusive of `from`; `to` defaults to HEAD. */
  obj({ kind: lit("range"), from: ref, to: opt(ref) }),
  obj({ kind: lit("branch"), base: ref }),
]);
/** A target resolved when the review starts: commits are pinned, so later commits don't move it. */
export const reviewTarget = union([
  obj({ kind: lit("uncommitted") }),
  obj({ kind: lit("commit"), commit: sha, subject: str() }),
  obj({
    kind: lit("range"),
    from: sha,
    to: sha,
    base: sha,
    count: int({ min: 1 }),
  }),
  obj({ kind: lit("branch"), base: str(), mergeBase: sha }),
]);
export const review = obj({
  /** The review conversation's ID. */
  id: idSchema,
  parent: idSchema,
  target: reviewTarget,
  reports: int({ min: 0 }),
  createdAt: int(),
});
/** Resolves the target in the parent's folder and writes the first message; nothing is created yet. */
export const prepareSchema = obj({
  parent: idSchema,
  target: targetInput,
  /** What the owner typed for this review only, appended to the prompt. */
  instructions: str({ max: 20_000 }),
  /** Asks the reviewer to call `report_review` by itself when its review is done. */
  autoReport: bool(),
});
export const prepared = obj({ target: reviewTarget, content: str() });
export const startSchema = obj({
  id: idSchema,
  requestId: str({ min: 1, max: 200 }),
  parent: idSchema,
  target: reviewTarget,
  /** The first message, as `prepare` wrote it (the owner may send any text anyway). */
  content: str({ min: 1, max: 100_000 }),
  model: modelSchema,
  thinking: thinkingSchema,
});
```

- `ReviewData` (server local): `prepare(prepareSchema) → prepared`,
  `start(startSchema) → { conversationId, submissionId }`, `mine({ conversation }) → review | null`,
  `report({ conversation, callId, report }) → { submissionId, parentTitle }`, and live queries `one({ id })` and
  `of({ parent })`.
- `Reviews` remote (server host): owner variant `prepare` and `start`; worker variant `mine({})` and
  `report({ callId, report })`, where the conversation comes from the worker principal.
- `ConversationReview` (`{ id }`, owner, state `review: nullable(review)`) and `ConversationReviews`
  (`{ parent }`, owner, state `reviews: arr(review)`), like `ConversationRow`.
- Add `nothing_to_review` and `review_not_found` to `ErrorCode`. Reuse `commit_not_found` and `not_git`.

### Storage (`plugins/reviews/storage.ts`)

```ts
export const Reviews = defineTable("reviews", {
  version: 1,
  columns: {
    id: str(),
    parent: str(),
    requestId: str(),
    target: json(reviewTarget, { version: 1 }),
    reports: int(),
    createdAt: int(),
  },
  key: ["id"],
  indexes: { by_parent: ["parent", "createdAt"] },
});
```

### Target resolution (`plugins/reviews/git.ts`)

Run Git with `runGit` from `@alex/app/v1/node`, in the parent's `cwd`. Pass `--end-of-options` before every
owner-supplied ref.

- Not a repository (`git rev-parse --show-toplevel` fails) → `domainError("not_git", "Not a git project")`.
- `resolve(ref)`: `git rev-parse --verify --quiet --end-of-options <ref>^{commit}`; failure →
  `domainError("commit_not_found", "No commit named <ref>")`.
- `uncommitted`: `git status --porcelain` empty → `domainError("nothing_to_review", "No uncommitted changes")`.
- `commit`: pin the SHA, read the subject (`git log -1 --format=%s`).
- `range`: pin `from` and `to` (default `HEAD`). `from` must be an ancestor of `to`
  (`git merge-base --is-ancestor`), else `invalid("args", "<from> isn't before <to>")`. `base` is `from^`, or the
  empty tree for a root commit (`git hash-object -t tree /dev/null`, which also works in SHA-256 repositories).
  `count`: `git rev-list --count <base>..<to>`.
- `branch`: `mergeBase = git merge-base HEAD <base>`. Nothing committed since and a clean folder →
  `nothing_to_review`.
- `check(target)`, for `start`: every pinned SHA still names a commit (`git cat-file -e <sha>^{commit}`), else
  `commit_not_found`.

### Prompt (`plugins/reviews/prompt.ts`)

Pure functions, unit tested through the integration test.

- `RUBRIC`: the text of `QUALITY_REVIEW_RUBRIC` from the pi extension, adapted to Alex's voice.
- `targetHint(target)`: `uncommitted changes`, `commit abc1234 "subject"`, `3 commits abc1234..def5678`,
  `branch against main`.
- `reviewMessage(target, instructions, autoReport)`: the first message, in pi's order. Its first line is
  `Review <hint>.`, which also becomes the conversation's title. Then the rubric, then "Please perform a code
  review with the following focus:" and the scope with the exact commands:

  | Target        | Commands in the message                                                                         |
  | ------------- | ----------------------------------------------------------------------------------------------- |
  | `uncommitted` | `git status --short`, `git diff HEAD`, and read each untracked file (`??`)                      |
  | `commit`      | `git show --stat <sha>`, then `git show <sha>`                                                  |
  | `range`       | `git log --oneline <base>..<to>`, `git diff <base> <to>`                                        |
  | `branch`      | `git log --oneline <mergeBase>..HEAD`, `git diff <mergeBase>` (includes uncommitted), untracked |

  Then: "This folder is shared with the conversation that made these changes. Number findings by priority, with
  `path:line`, why it matters, and a suggested change. Keep defects apart from optional improvements." With
  `autoReport`: "When your review is done, send it back with `report_review`." Without it: "When I ask you to
  report back, use `report_review`." Last, under "Instructions for this review:", the owner's `instructions`, when
  there are any.

- `reportMessage(review, title, report)`: what the parent receives:

  ```
  Review report from "<review title>" (<target hint>).

  <review-report conversation="<review id>">
  <report>
  </review-report>

  Address the open findings in order of importance. The reviewer already made the changes listed under Fixed in
  this folder; don't redo them. If you think a finding is wrong, say why. Run the relevant checks when you're done.
  ```

### Server (`plugins/reviews/server.ts`)

`prepare(input)`: read the parent's catalog row (`Catalog.get`), resolve the target in its `cwd`, and answer
`{ target, content: reviewMessage(...) }`. It writes nothing. The dialog calls it when the owner presses **Start
review**, so ref and "nothing to review" errors show in the dialog, before anything is created.

`start(input)`, idempotent by `id` and `requestId` like `Catalog.create`:

1. An existing row with the same `requestId` → forward to `Catalog.create` (which answers the same conversation);
   another `requestId` → `invalid("args", "Conversation ID already in use")`.
2. Read the parent's catalog row, and `check` the target in its `cwd`.
3. Write the `reviews` row **before** the conversation exists, so the reviewer's worker finds it on its first
   activation.
4. `Catalog.create({ id, projectId: parent.projectId, checkout: { conversation: parent.id }, model, thinking,
content, requestId })`.
5. If the create is refused before admission, delete the row. Otherwise keep it.

`report({ conversation, callId, report })` (worker variant, conversation from the principal):

1. The `reviews` row, or `domainError("review_not_found", …)`.
2. The parent's catalog row; a deleted parent → `domainError("conversation_not_found", "The main conversation was
deleted")`.
3. `Chat.send` to the parent as the server: `content: reportMessage(...)`,
   `requestId: review:<id>:<callId>` (hash it with SHA-256 if it would exceed 200 characters),
   `whenBusy: "followUp"`. A replayed tool call has the same `callId`, so it never sends twice.
4. `reports + 1` in a transaction. Answer `{ submissionId, parentTitle }`.

`onLive`: delete review rows whose review conversation is gone (their catalog row is missing).

### Worker (`plugins/reviews/worker.ts`)

Like `plugins/developer/worker.ts`: in `self.open`, ask `Reviews.mine({})` as the worker. For a review, set the
extension `alex.review`, which has no prompt section, only the tool. The first message carries the review.

- Tool `report_review`, `replay: "safe"`:

  ```ts
  parameters: obj({
    /** Markdown with `## Open` and `## Fixed` sections; an empty section says "None". */
    report: str({ min: 1, max: 100_000 }),
  }),
  ```

  Description: "Sends your review report to the conversation whose changes you reviewed. Its agent addresses the
  open findings. Call it once per report; each call sends a new message." `execute` calls `Reviews.report` with
  `api.callId`, and answers `Sent to "<parent title>". Its agent will address the open findings.` A
  `conversation_not_found` answer is `isError`, telling the agent to give the report to the owner here instead.

Also contribute an `InputGates` entry that awaits the opened object, so the first send can never commit before the
extension is set.

### Tests

New file `apps/backend/test/reviews/reviews.test.ts`, test
`"a review runs in the parent's worktree and reports back to it"`:

- `gitRepo()`, a project, and a parent conversation in a new worktree; commit a change in the worktree.
- `Reviews.prepare` with `{ kind: "commit", ref: "HEAD" }` pins the full SHA, and its `content` has
  `git show <sha>`. `Reviews.start` with that → the review conversation's `cwd` is the worktree's, and its first
  message is that content.
- The reviewer's faux answer calls `report_review` (`fauxToolCall`). The parent's transcript gets one user message
  whose text contains `<review-report`, then answers it.
- A retried `start` (same request ID) answers the same conversation.
- Not done: a restart during the tool call. The report's request ID comes from the tool's call ID, and `Chat.send`'s
  idempotency by request ID is already covered by the chat tests.
- Refusals from `prepare`: `uncommitted` in a clean folder → `nothing_to_review`; `{ kind: "commit", ref: "nope" }` →
  `commit_not_found`; a ref starting with `-` → `invalid` (schema); a range whose `from` isn't an ancestor →
  `invalid`.
- A conversation that isn't a review has no `report_review` tool: the faux provider doesn't see tool lists, so
  every conversation's first turn calls it, and the parent's call fails.

### Docs

- `docs/architecture.md`: a new **Reviews** section: a review is a conversation in the parent's folder with its own
  model; the server pins the target and writes the review prompt, which is the conversation's first message; only
  review conversations get `report_review`; a report is a message to the parent that starts a turn, sent once per
  tool call, and runs after the parent's current turn if it is working.
- `docs/storage.md`: add `` `alex.review-data` table `reviews` (v1), `target` (v1) ``.

Commit message: "Stored data: adds table `reviews` v1 (new, empty); no existing data changes."

**Commit:** `feat(reviews): review a conversation's changes in a new conversation`

---

## Phase 3: Start a review and report back from the web app

### Review dialog (`features/reviews/review-dialog.tsx`)

Opened for the current conversation, only when `ConversationFiles.repo` isn't `null`. One body in two shells, like
`branch-tree.tsx`: a centered `Dialog` on desktop, a bottom `Sheet` on phones (`useIsMobile()`). See
[Mobile](#mobile).

The body is stepwise, like `worktree-choice.tsx` (destination, then base), never a form with nested pickers. Each
picker step replaces the summary and has a **Back** button (`ArrowLeft`, `aria-label="Back to review"`). Back and
Escape return to the summary and keep everything chosen so far.

**Summary step**, top to bottom:

1. **Target**: one row per kind, each a 44px-high button showing its current choice, with a `ChevronRight` when it
   opens a picker:
   - **Uncommitted changes**, with `n files`. Disabled, with "No changes", when `changes` is empty. No picker.
   - **Branch**, with `against <base>`. Opens the base step. Default base: the worktree's `base` when the
     conversation has a worktree, else `main` or `master` if present.
   - **Commit**, with `<short> <subject>`. Opens the commit step.
   - **Range**, with `<from>..<to>`. Opens the From step, then the To step.
2. **Instructions for this review** (`Textarea`, optional).
3. **Model** and thinking: `model-thinking-picker.tsx`. Default: the model of this parent's latest review, else
   the parent's model.
4. **Report back when done** (`Switch`, off). It only changes the prompt.
5. A note when the parent is working: "Alex is still working here. The review sees the folder as it is when it
   reads it."
6. **Start review** (primary), in a footer that stays visible. Errors show above it (`role="alert"`).

**Picker steps** use the shadcn `Command` list with a search input, like the worktree base step:

- **Base**: `ProjectData.branches`, local first, then remote.
- **Commit**: `ConversationFiles.log`, 50 at a time, with **Load more** at the end of the list.
- **Range From**, then **Range To**: the same commit list. To starts at HEAD and lists only commits newer than From.

Picking a row selects that target and returns to the summary.

The default target follows pi's `getSmartDefault` in `targets.ts` (pure, unit tested): uncommitted when there are
changes, else branch when in a worktree or on a branch that isn't the default, else the latest commit.

**Start review** first calls `Reviews.prepare` (a spinner on the button; Git answers in milliseconds). A refusal
(nothing to review, an unknown ref) shows in the dialog, and nothing is created. Then the start goes through
`conversation-start.ts`: `Start` gains `review?: { parent, target }` (the prepared target), its `message.text` is
the prepared `content`, and the creator calls `Reviews.start` instead of `Conversations.create` for it. The page
opens `/c/<id>` at once and shows the exact first message while the review is created. A refused start goes back
to the parent conversation and reopens the dialog with the error, keeping what the owner chose.

### Commands and entry points

- `features/composer/commands.ts`: `BUILT_IN` gains
  `{ name: "review", description: "Review this conversation's changes in a new conversation", argumentHint: "[uncommitted | commit <ref> | range <from>[..<to>] | branch <base>] [instructions]", kind: "command" }`.
  `onCommand` becomes `(name: "tree" | "review", args: string) => void`.
- `review-args.ts` parses the arguments like pi's `parseArgs` (unit tested): a complete target opens the dialog
  with it selected and the instructions filled in; no or unknown arguments open the dialog with the default.
  Nothing starts without the dialog: the model is always chosen there.
- `conversation-header.tsx`: a `ReviewsButton` beside `BranchesButton`, built the same way (ghost icon button,
  `max-md:size-11`, a badge with the count of reviews). It opens a popover on desktop and a bottom sheet on phones,
  with **New review…** first, then the reviews. One button keeps the header from overflowing on a phone. Hidden when
  the folder isn't a Git repository.
- `features/shortcuts/shortcuts.tsx`: list `/review` next to the branch tree.

### In the review conversation (`review-bar.tsx`)

The reviewer has no worktree row of its own, so `WorktreeChip` would disappear. When the conversation is a review
whose parent has a worktree, show the parent's chip, and change its popover text to "This conversation works in
another conversation's worktree".

The first message is the whole review prompt. In the transcript, a review's first message shows its first line
(`Review <hint>.`) and the owner's instructions, with the rubric and commands folded under **Show prompt**. On a
phone the prompt would otherwise fill the screen.

`ConversationReview` for the open conversation. When it's a review, a bar above the transcript:
`Reviewing <target hint> for <parent title>` (a link to the parent) and a **Report back** button. The button sends,
through the outbox, "Report back now: call `report_review` with your open and fixed findings." It is disabled while
the reviewer is working.

### In the parent conversation

- `ConversationReviews` for the open conversation fills the `ReviewsButton` list: each row shows the target hint,
  a spinner while the reviewer works, and the report count, and opens the review.
- `conversation-view.tsx`, user messages: text with a `<review-report …>…</review-report>` block shows the text
  before it as usual, and the block as a `Collapsible` card, **Review report · <hint>**, rendered as Markdown, with a
  link to the review conversation. Parse it in `report-card.tsx` (`splitReport(text)`, unit tested). If the
  review-comments plan (`git-actions-and-review.md`, Phase 6b) is implemented first, share its collapsible card.

### Mobile

Phones are a first-class target, not a squeezed desktop. Follow the patterns already in the app:

- **Shells.** The dialog, the parent's reviews list, and every picker step open as a bottom `Sheet` with
  `max-h-[85dvh]` and `pb-[env(safe-area-inset-bottom)]`, like `branch-tree.tsx`. Only the step's list scrolls
  (`overflow-y-auto overscroll-contain`); the title, the search input, and the **Start review** footer stay put.
- **Touch targets.** Rows, header buttons, Back, and the report card's header are at least 44px high. Header icon
  buttons use `max-md:size-11`, like the branch tree button. Nothing depends on hover, right-click, or long-press.
- **Keyboard.**
  - Inputs are 16px on touch screens (`text-base`), so iOS doesn't zoom.
  - Search inputs for refs set `autoCapitalize="none"`, `autoCorrect="off"`, `spellCheck={false}`, and
    `enterKeyHint="search"`.
  - On phones, opening a step doesn't focus its search input: the keyboard would cover the list. Focus it on
    desktop, as `worktree-choice.tsx` does.
  - With the keyboard open, the footer stays above it (`dvh`, not `vh`).
- **Entry points that need no typing.** `/review` works from the composer's `/` menu, and the header's
  `ReviewsButton` has **New review…**, so starting a review never requires typing arguments on a phone keyboard.
- **Panels.** On phones the Files panel covers the conversation. Starting a review from it (Phase 4) closes the
  panel, so the owner lands on the review's transcript.
- **Review bar.** One line. The target hint truncates (`truncate`, full text in `title`). Below `md`, the parent
  link reads **Main conversation**, and **Report back** keeps its label. The bar never covers the composer.
- **Report card.** Code blocks scroll sideways inside the card (`overflow-x-auto`), never the page. Collapsed by
  default on phones, open by default on desktop.
- **Verify on a phone**, not only in device emulation: start each target kind, open and close every step with
  the keyboard up, report back, and read the report. Use remote access (`docs/operations.md`) or the LAN address.

### Tests

- `review-args.test.ts`: each form, `range a..b` and `range a`, instructions after the reference, unknown modes.
- `targets.test.ts`: the default target for dirty, worktree, feature branch, and default branch states.
- `review-dialog.test.tsx` (happy-dom): leaving a picker step with Back keeps the typed instructions and the
  previous target. This is the state a phone user loses most easily, because every picker replaces the summary.
- No markup or styling tests.

### Docs

`docs/architecture.md`, the Reviews section: how to start one (`/review`, the header's Reviews button), the dialog's defaults,
that it is a bottom sheet on phones, the bars in both conversations, and how a report shows in the parent.

**Commit:** `feat(web): start a review and report back`

---

## Phase 4: Review from the Changes panel

- Changes section header: **Review…** opens the dialog with **Uncommitted changes** selected.
- Commit view header (`commit-view.tsx`): **Review…**, a small menu with **This commit** and **From here to
  HEAD** (a range).

Use visible buttons, not row menus: they need no hover or long-press, and they don't depend on the row menus in
`git-actions-and-review.md`. All of them open the Phase 3 dialog with the target filled in, at its summary step,
and close the panel on phones. No backend change. A project preview (before the first message) has no conversation
to review, so it has no **Review…** buttons, even where `git-actions-and-review.md` gives previews other actions.

### Tests

None beyond Phase 3: these only prefill the dialog.

**Commit:** `feat(files): start a review from the Changes panel`

---

## Phase 5 (optional): Give the reviewer the parent's task

Only after the owner asks for it.

- `Reviews.prepare` reads the parent's first user message (its current branch, `Transcript.entries` ascending,
  limit 1), cut to 8,000 characters.
- `reviewMessage` adds "The changes were made for this request:" and that text, so the reviewer can judge
  whether the work does what was asked. It's part of the first message, so nothing new is stored.
- Extend the Phase 2 test: the prepared content contains the parent's first message.

**Commit:** `feat(reviews): show the reviewer the task behind the changes`

---

## Out of scope

- Pull request reviews through `gh` (they need a checkout switch, which a shared folder must not do) and folder
  snapshot reviews.
- Reviewing a project checkout before any conversation exists (the new-conversation page).
- Reviewing in an isolated copy (a separate worktree at the target's commit).
- Pinning uncommitted changes with `git stash create`.
- Several reviewers at once with merged reports, findings as checklists with resolution state, and nesting reviews
  under their parent in the sidebar.

## Commit checklist

For every commit, in this order:

1. Update the doc named in the phase.
2. `npm run format`
3. `npm run format:check`, `npm run typecheck`, `npm test`, `npm run build`. All must pass. Don't skip, weaken,
   or move tests.
4. Phases 3 and 4: check the [Mobile](#mobile) list on a phone.
5. Commit on `main` with the phase's message. Phases 1 and 2 also say how stored data migrates.
6. Delete this plan in the commit that finishes the last phase you implement, and move anything still relevant
   into `docs/architecture.md`.
