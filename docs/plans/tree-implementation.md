# Implementation guide: Branch tree

This guide is for the agent that implements [the branch tree](tree.md). The spec
says what to build and why. This guide says where and how. If they disagree,
the spec wins; ask the owner.

Read first, in this order:

1. `AGENTS.md`, `docs/architecture.md`, and `docs/storage.md`.
2. [tree.md](tree.md), the approved spec.
3. p2's version, which this ports: `../pi/apps/p2/docs/tree.md` and
   `../pi/apps/p2/plugins/tree/worker.ts`. Alex pins pi 1.5.2; check that a p2
   file is the same there with
   `git -C ../pi show b4afdddf4:apps/p2/plugins/tree/worker.ts`.
4. Durable's forks: `../pi/packages/durable/docs/spec.md` §2.1 (context), §3.7
   (forks), and the `fork`/`createConversation` paragraphs under "Harness"
   (search for "creation hook"); example
   `../pi/packages/durable/test/examples/02-forks.ts`.
5. The signatures you will call, in
   `node_modules/@earendil-works/pi-durable/dist/`: `types.d.ts` (`Tx`,
   `ConversationRecord`, `EntryRecord`, `defineDoc`) and `harness/types.d.ts`
   (`Conversation`, `Harness.usage`, `observeConversation`, `configure`).

## Vocabulary

- **Conversation**: the sidebar item, its catalog row, and its worker. Its ID
  is a UUIDv7 string.
- **Branch**: a Durable conversation inside the worker's store that is listed
  in `alex.branches`. Its ID is Durable's numeric `ConversationId`. Conversation
  1 (`ROOT_CONVERSATION_ID`) is the original branch and is always listed.
- **Current branch**: `alex.branches.current`, where the next message goes.
- **Message entry**: an entry the tree shows and a pick accepts:
  - a **user message**: kind `alex.user` or `pi.user`, without `head`;
  - an **answer**: kind `pi.assistant` (`AssistantEntry.is(entry)`) whose
    message has at least one non-empty text part and **no** `toolCall` part.
    That is the turn's final answer. Assistant entries with tool calls are
    mid-turn and are never picked.
- **Point**: the entry a new branch continues after. For a user message, it is
  the entry visible just before it (none for the first message). For an answer,
  it is the answer itself.
- **Own entries** of a branch: its entries with IDs above `record.parent.at`
  (all of them for conversation 1 and for created, non-forked branches). Entry
  IDs are store-wide and increase, so this is exact.

Contracts keep Alex's existing style: entry and branch IDs cross the wire as
decimal strings (`^[1-9][0-9]*$`, as `Chat.entries` already does), and stored
documents keep numbers.

## Design overview

```text
worker store
 ├─ alex.branches (store-wide Durable doc)   current + listed branches
 ├─ conversation 1  alex.conversation doc    title, model, thinking, settled (conversation-wide)
 ├─ conversation 3  fork of 1 at entry 8
 └─ conversation 6  fork of 3 at entry 12

Chat        {conversation}           conversation-wide: meta, stats, draft, branches,
                                     send/stop/continue/withdraw/configure/saveDraft,
                                     tree/navigate/select
Transcript  {conversation, branch}   one branch: view, context, entries
```

Why `Chat.view` moves out to a new `Transcript` object: a Chord watch
publishes patch `ops` (`WatchCall` in `chord/dist/watch.d.ts`), and the web
merges every view into one `ConversationTranscript`. A view that silently
switched branches would need hand-made ops and would mix two branches' entries
in the page's cache. One object per branch keeps each transcript cache clean:
a switch means holding another `Transcript`.

## Commit 1: `refactor(worker): use the current branch instead of the root`

Nothing changes for the user. Every existing test must still pass, after the
mechanical move from `chat.view`/`chat.entries` to `Transcript`.

### 1.1 The branches doc and helpers

New file `apps/backend/src/harness/branches-doc.ts`:

```ts
import {
  defineDoc,
  ROOT_CONVERSATION_ID,
  type ConversationId,
  type Harness,
} from "@earendil-works/pi-durable";
import type { Context } from "@earendil-works/chord/context";

export type BranchesState = {
  current: number;
  branches: { conversation: number; label: string | null; createdAt: number }[];
};
const ONLY_ROOT = (): BranchesState => ({
  current: ROOT_CONVERSATION_ID,
  branches: [{ conversation: ROOT_CONVERSATION_ID, label: null, createdAt: 0 }],
});
/** The conversation's branches. An absent doc is conversation 1 alone: homes from before branches need no migration. */
export const BranchesDoc = defineDoc<BranchesState>({
  kind: "alex.branches",
  version: 1,
  scope: "session",
  initial: ONLY_ROOT,
  checkpointWhen: () => true,
});
export async function branchesOf(
  durable: Harness,
  context: Context,
): Promise<BranchesState> {
  return (await durable.snapshot(BranchesDoc, context)) ?? ONLY_ROOT();
}
export async function currentConversation(
  durable: Harness,
  context: Context,
): Promise<ConversationId> {
  return ((await durable.snapshot(BranchesDoc, context))?.current ??
    ROOT_CONVERSATION_ID) as ConversationId;
}
```

Keep the initial value in one constant used by both `initial` and
`branchesOf`. Check the exact `snapshot` overload for session docs in
`types.d.ts` (`snapshot(token, context)`).

In the same file, add the only ways plugins reach conversation 1. After this
commit, plugins never name `ROOT_CONVERSATION_ID` (see
[1.6](#16-lint-guard)), so every use says which of the two meanings it has:

```ts
/** The conversation-wide metadata (title, model, thinking, settled), kept on conversation 1. */
export const conversationMeta = (durable: Harness, context: Context) =>
  durable.snapshot(ConversationDoc, ROOT_CONVERSATION_ID, context);
/** The metadata as a draft, for writing in a commit. Never in a commit that forks (see Pitfalls). */
export const metaDraft = (tx: Tx) =>
  tx.doc(ConversationDoc, ROOT_CONVERSATION_ID);
/** Observes the metadata, for `Chat.meta`. */
export const observeMeta = (
  durable: Harness,
  observer: Observer<Readonly<ConversationMeta>>,
  context: Context,
) =>
  durable.observeDoc(ConversationDoc, ROOT_CONVERSATION_ID, observer, context);
/** Conversation 1 is never dropped and its label is the title. */
export const isOriginalBranch = (id: number) => id === ROOT_CONVERSATION_ID;
```

Export all of these, and `BranchesDoc`, `BranchesState`, `branchesOf`, and
`currentConversation`, from `apps/backend/src/app/v1/worker.ts`, next to
`ConversationDoc`.

Commit 1 never writes the doc. Commit 2 adds every write.

### 1.2 Chat contract split

`apps/backend/plugins/chat/contract.ts`:

- Remove `view` from `state` and `entries` from `methods`.
- `statsSchema` becomes `obj({ tokens: num(), cost: num() })`: the whole
  conversation's usage. `contextTokens` moves to the transcript.
- Add `branchesSchema` to Chat's state:

  ```ts
  const branchId = entryId; // same decimal-string pattern
  export const branchesSchema = obj({
    current: branchId,
    branches: arr(obj({ id: branchId, label: nullable(str()) })),
  });
  ```

  In commit 1, this is always `{ current: "1", branches: [{ id: "1", label: null }] }`.
- Add the per-branch objects:

  ```ts
  export const contextSchema = obj({ contextTokens: num() });
  /** One branch's transcript in the worker, shared by every holder of it. */
  export const TranscriptData = local("alex.chat-transcript", {
    version: 1,
    params: { branch: str() },
    members: { view: viewSchema, context: contextSchema, entries: method(entriesQuery, entriesPage) },
  });
  export const Transcript = remote("alex.transcript", {
    version: 1,
    params: { conversation: str(), branch: entryId },
    hostAddress: conversationHost,
    variants: { owner: { state: { view: viewSchema, context: contextSchema }, methods: { entries: method(entriesQuery, entriesPage) } } },
  });
  ```

Contracts in Alex are changed in place at version 1. There is no `evolve` and
no compatibility layer; migrate every caller in the same commit.

### 1.3 Chat worker

`apps/backend/plugins/chat/worker.ts`:

- **`TranscriptData` factory**: move the existing `root` native,
  `view = self.follow(observeConversation(…))`, the `ContextTally` block, and
  the `entries` method here, parameterized by `Number(params.branch)`. In the
  native's `open`, refuse a branch that isn't listed (`branchesOf(...)`) with
  `domainError("branch_not_found", "Branch not found")`, so a hold on it fails.
  Add `"branch_not_found"` to `ErrorCode` in `apps/backend/src/app/v1/index.ts`.
  `context` replaces the old `stats.contextTokens`.
- **`Transcript` factory**: `requireOwner(principal)`,
  `self.get(TranscriptData, { branch })`, and expose `view`, `context`, and
  `ownerMethods(data, ["entries"])`.
- **`ChatData`** keeps meta, draft, and the methods.
  - Every place that means "the conversation that runs" reads the current
    branch at each use: `send` (`submissionByRequest`, `submit`), `stop`
    (`InboxDoc`, `abortSubmission`, `abort`), `continue`, `withdraw`, and
    `configure`'s busy check and `configure(tx, …)`. Get a handle with
    `harness().durable.conversation(current, ctx)` per call. Delete the
    `root` native from `ChatData`: it caches a handle, and the current branch
    changes. `TranscriptData` may keep its own native, because its branch is
    fixed by its params.
  - Everything conversation-wide goes through the 1.1 helpers:
    `metaDraft(tx)` for title, settled, model, and thinking writes, and
    `observeMeta` for `meta`.
  - **`stats`**: `{ tokens, cost }` from `harness().durable.usage(ctx)`, the
    store total over every conversation's `pi.usage`. Compute tokens and cost
    as the web's `usageTotals` does today (`apps/web/src/features/conversations/selectors.ts`)
    so the numbers don't change. Recompute on commits that change usage:
    `harness().durable.observeCommits(...)` (see the search worker's
    `CommitSignal`). Filter the publication's changes to documents of kind
    `pi.usage` if the change shape allows it (check `CommitPublication` in
    `types.d.ts`), otherwise recompute on every commit. Follow it with
    `self.follow` or a native, never module state.
  - **`branches`**: `self.follow` on `observeDoc(BranchesDoc, …)`, derived to
    the wire shape. An absent doc derives to the initial value.

### 1.4 Other worker plugins

- `apps/backend/plugins/status/worker.ts`: `LiveDoc` and the newest-answer
  scan read `currentConversation(durable, ctx)` at each report.
- `apps/backend/plugins/titles/titles.ts` and `worker.ts`: the title belongs
  to the conversation. The `afterRun` hook reads it with `conversationMeta`
  (through `api`'s reader if the hook has no harness; check `api.snapshot`'s
  signature), and `GenerateTitle` writes it with `metaDraft(tx)`. Neither uses
  `api.conversationId` or `runtime.conversationId` for the doc. Keep the hook's
  first-message read on the run's conversation (fork-aware entries start with
  the original first message). The `titles/worker.ts` report reads
  `conversationMeta`.
- `apps/backend/plugins/search/worker.ts`: no change in this commit.
- `apps/backend/src/harness/core.ts`: no change. `harness.root(...)` still
  creates conversation 1.

### 1.5 Web

- `apps/web/src/features/conversations/use-conversation.ts`: split the replica
  into two parts and keep the merged `Snapshot` shape, so the consumers barely
  change:
  - the **chat part** holds `Chat({ conversation })` and follows `state`,
    `meta`, `stats`, `draft`, and the new `branches`;
  - the **branch part** holds
    `Transcript({ conversation, branch: branches.current })` and owns the
    `ConversationTranscript`, `view`, `context`, `loadEarlier`, `fillGap`, and
    `loadAround`. `entryLoader` and `loadAround` in `transcript-loader.ts`
    take the `Transcript` reference instead of `Chat`.
  - When `branches.current` changes, hold the new `Transcript` and keep showing
    the old branch part until the new one has its first view. That avoids a
    blank flash, and the old hold is released then.
  - `Snapshot.stats` becomes `{ tokens, cost }`, and a new `Snapshot.context`
    holds `{ contextTokens }`.
- `apps/web/src/components/composer.tsx`: tokens and cost come from
  `stats` instead of `usageTotals(view.docs["pi.usage"])`, and context from
  `context.contextTokens`. Delete `usageTotals` if nothing else uses it.
- `apps/web/src/features/composer/use-outbox.ts` keeps using `replica.chat`
  for `send`, and the merged snapshot's `view` for reconciling.
- Search the web for every other `chat.view`, `chat.entries`, `s.stats`, and
  `contextTokens` use, and move it.

### 1.6 Lint guard

In `biome.json`, extend the existing `apps/backend/plugins/**` override's
`noRestrictedImports` options with a `paths` entry next to its `patterns`:

```json
"paths": {
  "@earendil-works/pi-durable": {
    "importNames": ["ROOT_CONVERSATION_ID"],
    "message": "Use currentConversation() for the branch that runs, or the conversation-wide helpers in @alex/app/v1/worker."
  }
}
```

`npm run format:check` runs the linter, so a plugin that names conversation 1
directly fails before commit. Prove the rule works once: add the import to a
plugin, see `format:check` fail, then remove it. `src/` and tests are outside
the override and may still use the constant.

### 1.7 Tests

- Add a fixture helper in `apps/backend/test/support/workers.ts`:
  `transcript(id, branch = "1")` returns
  `client.get(Transcript, { conversation: id, branch }, ctx)`.
- Move the `chat.view`/`chat.entries` uses in `test/chat/*.test.ts`,
  `test/resources/prompt.test.ts`, `test/search/feed.test.ts`, and
  `test/workers/*.test.ts` to it. Find them with
  `grep -rn "chat\.view\|\.entries(" apps/backend/test`.
- New test in `apps/backend/test/chat/chat.test.ts`: a new conversation's
  `chat.branches` is `{ current: "1", branches: [{ id: "1", label: null }] }`,
  and a `Transcript` hold on branch `"2"` fails with `branch_not_found`.
- Assert in one existing test that `chat.stats.tokens` grows after an answer.

### 1.8 Docs

- `docs/architecture.md` ("Conversation workers"): a conversation's worker
  holds branches; `Chat` is conversation-wide, `Transcript` is per branch;
  conversation-wide metadata lives on conversation 1.
- `docs/storage.md`: add `alex.branches` (v1) to the inventory, noting that
  it's absent until first written and an absent doc is conversation 1 alone.
- Commit message: "Stored data: new Durable doc alex.branches v1, not written
  yet; absent reads as conversation 1. No migration."

## Commit 2: `feat(tree): branches in the chat plugin`

Backend only. The web still compiles because these are additions.

### 2.1 Contract additions

Add to Chat's `methods` (and `CHAT_METHODS`):

```ts
const nodeSchema = obj({
  entry: entryId,
  /** The node before it on its line; null for the first message. */
  parent: nullable(entryId),
  /** The branch whose own entries hold it. */
  branch: branchId,
  role: oneOf(["user", "assistant"]),
  /** One line, at most 200 characters. */
  text: str(),
});
tree: method(obj({}), obj({
  /** In entry ID order: a parent always comes first. */
  nodes: arr(nodeSchema),
  branches: arr(obj({ id: branchId, label: nullable(str()) })),
  current: branchId,
  /** The current branch's last node: where the next message continues; null before the first message. */
  position: nullable(entryId),
})),
/** Continues at `entry` with pi's rules; `text` is the picked user message's, for the composer. */
navigate: method(obj({ entry: entryId }), obj({ branch: branchId, text: nullable(str()) })),
/** Continues at the end of a listed branch. */
select: method(obj({ branch: branchId })),
```

### 2.2 `apps/backend/plugins/chat/branches.ts` (new)

Port `../pi/apps/p2/plugins/tree/worker.ts`, starting the file with
`// Adapted from pi/apps/p2/plugins/tree/worker.ts (MIT).` Plain functions over
the `Harness`, no module state. `chat/worker.ts` wires them into `ChatData`
behind `worker().liveness.call(...)`.

**Helpers**

- `roleOf(entry)`: `"user"` for a user message, `"assistant"` for an answer,
  `undefined` otherwise (see [Vocabulary](#vocabulary)).
- `textOf(entry)`: the message's text. For a user message, the content's text
  parts. For an answer, its text parts.
- `oneLine(text)`: collapse whitespace, trim, `slice(0, 200)`.
- `assertIdle(tx, current)`: throws
  `domainError("conversation_busy", "Stop the conversation first")` when the
  current branch's `LiveDoc.run` is set or its `InboxDoc` holds an input. It
  reads with `tx.doc` and never changes either doc. It runs **inside** the
  switching commit, so a send that commits first is always seen: Durable
  serializes commits.
- `ownEntries(conversation, record, ctx)`: pages of
  `entries({ minEntryId: (record.parent?.at ?? 0) + 1, order: "ascending" }, 500)`.
- `isEmpty(tx, id)`: false for conversation 1. Otherwise
  `(await tx.latestEntryId(id)) === (await tx.conversation(id))?.parent?.at`,
  which is undefined for a created branch with no entries.

**`readTree(durable, ctx)`** follows p2's `readTree`, but covers **listed**
branches only (from `branchesOf`), with the Alex node rule. Read the records
with `durable.commit((tx) => tx.conversation(id))`. Records are table reads,
which only commits allow; one commit can read them all. A branch's first own
node hangs below the last node at or before `parent.at` on its parent's line.
`position` is the last node on the current branch's line. Scanning the whole
history on each call is fine.

**One function changes branches.** Every branch change, whether from a pick,
a search hit in another branch, or Cancel, is a plan handed to `switchTo`. Only
`switchTo` calls `tx.forkConversation`, `tx.createConversation`, or writes
`BranchesDoc`:

```ts
type Switch =
  | { kind: "existing"; branch: ConversationId }
  | { kind: "fork"; point: EntryRecord; label: string }
  | { kind: "create"; label: string };

/** The one commit that changes the current branch. `meta` is read before it: see Pitfalls. */
async function switchTo(
  durable: Harness,
  change: Switch,
  meta: ConversationMeta,
  context: Context,
): Promise<ConversationId> {
  return durable.commit(async (tx) => {
    const state = await tx.doc(BranchesDoc);
    await assertIdle(tx, state.current as ConversationId);
    if (!isOriginalBranch(state.current) && (await isEmpty(tx, state.current)))
      state.branches = state.branches.filter(
        (b) => b.conversation !== state.current,
      );
    const target =
      change.kind === "existing"
        ? change.branch
        : change.kind === "fork"
          ? (
              await tx.forkConversation(
                change.point.conversationId,
                change.point.id,
                OWNERLESS,
              )
            ).id
          : (await tx.createConversation(OWNERLESS)).id;
    await configure(tx, target, agentFor(meta, change.kind === "create"));
    if (change.kind !== "existing")
      state.branches.push({
        conversation: target,
        label: change.label,
        createdAt: Date.now(),
      });
    state.current = target;
    return target;
  }, context);
}

/** The agent fields a switched-to branch gets: conversation-wide model and thinking, plus `cwd` for a created one. */
function agentFor(meta: ConversationMeta, created: boolean): AgentChange {
  return {
    model: meta.model,
    thinkingLevel: meta.thinking,
    ...(created ? { cwd: meta.cwd } : {}),
  };
}
```

What this shape guarantees:

- The fork source is `point.conversationId`, the branch that **stores** the
  point. There is no parameter for "the branch it was picked in".
- The callback gets `meta` as a value. It has no reason to call `metaDraft`,
  and it must not (see Pitfalls).
- A label is written only when a branch is added.
- The busy check, the drop, the fork, the model, and the switch commit
  together or not at all.

If switching to `existing` would leave the current branch unchanged, callers
return before calling `switchTo`, so nothing is written.

**`navigate(durable, entry, ctx)`** builds the plan:

1. `chosen = tx.entry(entry)`. Throw `invalid("args", "Unknown message")` when
   it's missing or its `conversationId` isn't listed. Throw
   `invalid("args", "Only messages can be picked")` when `roleOf` is undefined.
2. `point`: for a user message, the entry visible just before it on the branch
   that stores it,
   `(await storing.entries({ maxEntryId: entry - 1 }, 1, undefined, ctx)).items[0]`,
   possibly none. For an answer, `chosen` itself.
3. `text`: `textOf(chosen)` for a user message, else `null`.
4. **Reuse**: find a listed branch whose `latestEntryId` equals `point?.id`,
   checking the current branch first. If that is the current branch, return
   `{ branch: current, text }` and change nothing.
5. Plan: `existing` for a reused branch, `fork` with `point` when there is
   one, `create` before the first message. The label is
   `oneLine(textOf(chosen))`.
6. `meta = await conversationMeta(durable, ctx)`, then
   `switchTo(durable, plan, meta, ctx)`.
7. Return `{ branch: String(target), text }`.

When the current branch is the target (step 4), no commit runs, so the busy
check doesn't either. That's right: nothing changes.

**`select(durable, branch, ctx)`**: throw
`domainError("branch_not_found", …)` if the branch isn't listed, and return if
it's the current branch. Otherwise read `meta` with `conversationMeta` and call
`switchTo(durable, { kind: "existing", branch }, meta, ctx)`.

After `navigate` and `select`, call the existing `report(ctx, false)` and
`status.push({}, ctx)`, so the catalog and the status follow at once.

### 2.3 Search across branches

- `apps/backend/plugins/search/contract.ts`: `indexedMessageSchema` and
  `messageHit` get `branch: int({ min: 1 })`.
- `apps/backend/plugins/search/db.ts`: `SCHEMA_VERSION = 2`. `messages` gets
  `branch INTEGER NOT NULL`, inserted, and returned in hits. Keep
  `UNIQUE(conversation, entryId)`: entry IDs are store-wide.
- `apps/backend/plugins/search/worker.ts`, `catchUp`:
  - Read the listed branches (`branchesOf`) at each pass, with their records
    (one commit).
  - `upper` = the largest `latestEntryId` over the listed branches.
  - For each branch, page its own entries in
    `[max(through, parent?.at ?? 0) + 1, upper]`, ascending, and send each
    page with `through` **unchanged** (the cursor read at the start). Send a
    final batch, empty if need be, with `through: upper`. Indexing is
    idempotent by entry ID, so an interrupted pass only repeats work. The old
    "each page moves the cursor" rule doesn't hold across branches.
  - `indexedMessage` gets the branch ID passed in.
- `apps/backend/plugins/search/server.ts` passes `branch` through.

### 2.4 Tests: `apps/backend/test/tree/tree.test.ts` (new)

Use `workerFixture({ responses })` with enough faux answers, and
`tokensPerSecond` high except where a run must still be going.

1. **Edit a message.** Send A, then B. `navigate` to B's user entry: the
   result is a new branch with `text` equal to B; `branches.current` is the
   new branch; its `Transcript` holds A's turn and not B. Send C: it lands in
   the new branch. Branch 1's `Transcript` still ends with B's answer. While
   C streams, `chat.stop` stops the new branch (its `pi.live` has no run
   afterwards), and the catalog row shows the conversation working, then
   waiting. `chat.meta.title` is unchanged after the branch's run, which
   shows titles still read conversation 1.
2. **Branch from an answer** in the middle, then send. `tree()` has both
   branches; the new branch's label is the answer's first line; nodes hang at
   the fork point; `position` is the new branch's last answer.
3. **Reuse.** `navigate` to the same point twice: one new branch. `navigate`
   to branch 1's last answer: switches to branch 1 and creates nothing.
4. **Drop.** `navigate` (creates a branch), then `select("1")` without
   sending: the branch is no longer listed.
5. **Busy.** With a slow stream running, `navigate` and `select` reject with
   `conversation_busy`.
6. **Model on switch.** `configure({ model })` while on branch 2, then
   `select("1")`: branch 1's `Transcript` view shows that model in
   `docs["pi.agent"]`.
7. **First message, in a project.** Create the conversation with a project,
   then `navigate` to its first user message: a created branch becomes
   current. Send; the faux answer calls
   `bash` with `pwd > tool-cwd.txt` (as `test/chat/admissions.test.ts`
   does). The file appears in the project folder, which proves the created
   branch got `cwd`.
8. **Search, including a rebuild.** A word only sent in branch 2 is found by
   `Search.search` with `branch: 2`. Then clear the index the way
   `test/search/feed.test.ts` does and let the worker catch up again: the
   word is found again with `branch: 2`, and a word from branch 1 with
   `branch: 1`.
9. **Stats.** `chat.stats.tokens` after answers on two branches exceeds either
   branch's own usage.
10. **Branch of a branch from an inherited entry.** On branch 2, pick a user
    message that branch 2 inherited from branch 1. The new branch's first
    `tree()` node hangs below the right parent node. History is the same
    whichever branch is forked, so this checks the tree, not the fork source;
    `switchTo` guarantees the source by shape.
11. **Reload.** Following `test/workers/reload.test.ts`, roll out a rebuilt
    `@alex/chat` while a `Transcript` on branch 2 is held: the hold stays
    live, and `chat.branches` still reports branch 2 as current.
12. **Absent doc.** A conversation that never branched reports
    `current: "1"`. Already covered in commit 1; don't repeat it.

### 2.5 Docs

- `docs/architecture.md`: new section "Branches" with the rules (pi's picks,
  reuse, drop, refused while running, labels, conversation-wide metadata, the
  model applied on switch, search across branches, cost over every branch).
- `docs/storage.md`: `alex.branches` is now written; `search.sqlite`
  `SCHEMA_VERSION` 2.
- Commit message: "Stored data: alex.branches v1 written on the first branch;
  absent reads as conversation 1. search.sqlite SCHEMA_VERSION 2: the derived
  index rebuilds as workers start."

## Commit 3: `feat(web): edit, branch from here, and the /tree picker`

Load the `better-ui` and `ui-polish` skills before the components. Use the
vendored shadcn components in `apps/web/src/components/ui/` and don't edit
them.

### 3.1 Commands and state

- `apps/web/src/features/conversations/commands.ts`: `navigate(id, entry)`,
  `select(id, branch)`, and `tree(id)` through `withContract(Chat, …)`.
- `ActiveConversation` (`use-active-conversation.ts`) gains:
  - `branches` (from the replica) and `treeOpen`/`openTree()`/`closeTree()`;
  - `branchAt(entry: number)`: calls `navigate`. If `text !== null`,
    `setComposerText(id, text)` replaces the composer silently (spec Q28).
    Records the Cancel bar state `{ previous: currentBefore, label }` when the
    branch changed, then focuses the composer. A branch that didn't change
    shows no bar;
  - `selectBranch(branch)`: calls `select` and records the Cancel bar state
    the same way;
  - `cancelBranch()`: `select(previous)`, then clears the bar.
  - Errors go through the existing `setError`. The server's
    `conversation_busy` message is the text shown.
- **Cancel bar state** lives only in the page's history entry. Follow
  `apps/web/src/features/files/panel.ts`, which keeps panel state in history
  state and validates what an older build wrote. Clear it when a message is
  sent (`submit`), and whenever `branches.current` is no longer the branch the
  bar was made for.

### 3.2 Transcript rows

- `selectors.ts`, `toItems`:
  - user items get `editable: boolean`: committed (`entryId` set) and the
    entry's kind is `alex.user` or `pi.user`. Add `kind` to the web's `entry`
    schema if it's missing (it's there).
  - assistant text items get `answer: boolean`: committed, the **last** text
    part of an assistant message that has no `toolCall` part;
  - a final pass sets `branchable: boolean` on answers: true when a user item
    (committed or outgoing) comes after it. That hides the icon on the current
    branch's last answer.
  - Unit tests in `selectors.test.ts` for all three flags.
- `conversation-view.tsx`:
  - user messages get a `MessageFooter` aligned end with an icon-only
    **Edit** button (`Pencil`), `aria-label="Edit message"`, and a `Tooltip`
    "Edit message". It's visible on row hover and focus-within, and always on
    `(hover: none)` devices. It calls `active.branchAt(entryId)`;
  - answers get **Branch from here** beside Copy when `branchable`: icon
    `GitBranchPlus` (see [Icons](#icons)), `aria-label="Branch from here"`,
    tooltip. It calls `active.branchAt(entryId)`. Give Copy a tooltip too, so
    the footer is consistent;
  - both stay enabled while running; the server refuses and the error shows.
    Don't duplicate the busy rule in the page.

### 3.3 `/tree` in the composer

- `apps/web/src/features/composer/commands.ts`: `MenuItem.kind` adds
  `"command"`. `menuItems(query, resources, { conversation: boolean })` lists
  the built-in commands first, when a conversation exists:
  `{ name: "tree", description: "Pick a point to continue from", kind: "command" }`.
  Unit test in `commands.test.ts`.
- `composer-completion.tsx`: icon for `"command"` is `ListTree`.
- `composer-input.tsx`: picking a `"command"` item removes the `/tree` token
  from the text (keep the rest) and calls a new `onCommand("tree")` prop
  instead of inserting text.
- `composer.tsx`, `send()`: when `draft.trim() === "/tree"` and a
  conversation exists, open the tree and clear the text instead of sending.
  That covers Enter after the menu was dismissed.

### 3.4 The tree picker

New `apps/web/src/features/conversations/branch-tree.ts`, pure and unit-tested:

- `layout(tree)` turns `nodes` into display rows: a depth-first walk from the
  roots with children in entry order. Indentation only grows where a node has
  two or more children (pi's style), and a chain stays at one indent. Each row
  has `{ node, depth, onPath, branchStart, label? }`:
  - `onPath`: on the line from the root to `position`;
  - `branchStart`: the first own node of a branch, carrying that branch's
    label (null shows the conversation title).
- `move(rows, index, key)`: ↑↓ ±1; ←→ the previous or next row that is a
  branch point (two or more children) or a `branchStart`; Home/End.
- The initial selection is the row of `position` (the first row when null).

New `apps/web/src/components/branch-tree.tsx`:

- Desktop: a `Popover` anchored to the composer, positioned like
  `ComposerCompletion` (`side="top"`, the anchor's width), at most `60vh`,
  scrolling inside. Phone (`useIsMobile`): a `Sheet` from the bottom, like
  `model-thinking-picker.tsx`.
- Loads `tree(id)` each time it opens, with a `Spinner` after 250 ms, and
  "Couldn't load the branches" with **Try again** on failure. No live updates.
- `role="tree"`, rows `role="treeitem"` with `aria-level` and
  `aria-selected`. The container keeps focus and uses
  `aria-activedescendant`, and the selected row scrolls into view
  (`block: "nearest"`).
- Each row: a one-line preview, a muted "You" or "Alex" marker, the path in
  stronger text, and the branch label before a `branchStart` row.
- Enter calls `active.branchAt(entry)`. On success it closes and focuses the
  composer. On `conversation_busy`, it shows the message inside the picker and
  stays open. Escape closes and focuses the composer. A pointer click on a
  row is the same as Enter.

### 3.5 Header and palette

- `conversation-header.tsx`: before `PanelButtons`, a `ListTree` icon button
  with `aria-label="Branches"`, a tooltip, and a count `Badge` like the
  Changes button, shown when `branches.length >= 2`. It opens the picker.
- `features/shortcuts/shortcuts.tsx`: add `"tree"` to `ShortcutId` and
  `ShortcutActions`, as `row("tree", "Branch tree", [], state.hasConversation)`.
  Check that `ShortcutKbd` renders nothing for an empty combo list. Wire the
  action in `layout.tsx` to `openTree()`.
- The picker's open state is one value per page (the `ActiveConversation`),
  shared by `/tree`, the palette, and the header.

### 3.6 Search hits in another branch

- `features/search/use-search-target.ts`: `SearchTarget` gains
  `branch: number`. `search-results.tsx` sets it from the hit.
- In `ConversationView`'s effects, when the target is for this conversation
  and its branch isn't current, call `active.selectBranch(String(branch))`
  once. If that fails, show the error and clear the target. Otherwise
  `useScrollToHit` finds the entry once the new branch's transcript loads, and
  `loadAround` already handles entries that aren't held.

### 3.7 Tests and docs

- Vitest: `branch-tree.test.ts` (layout, move, initial selection),
  `selectors.test.ts` (flags), and `commands.test.ts` (`/tree` listed first,
  only with a conversation). A happy-dom component test for the picker's keys
  if the existing component tests make that cheap
  (`model-thinking-picker.test.tsx` is the model).
- `docs/architecture.md`: the interface under "Branches": icons, `/tree`, the
  picker, the header icon, and the Cancel bar.
- Set the status in `tree.md` to "implemented".

## Icons

The composer footer already shows `GitBranch` for the project's git branch.
To keep "git branch" and "conversation branch" apart, Branch from here uses
`GitBranchPlus`, and the header button and the `/tree` command use `ListTree`.
Edit uses `Pencil`.

## Pitfalls

Each pitfall has a **prevention** (the code's shape makes the mistake hard to
write) and a **check** (something that fails when it's written anyway). Rely on
the prevention first. Don't add runtime guards beyond the ones named here:
validate at the contract boundary and trust internal types.

### 1. Code goes back to conversation 1

The risk: code that means "the branch that runs" uses conversation 1 or a
cached handle. Sends, stops, and status then hit the wrong branch, silently,
only after a branch exists.

- **Prevention:** plugins can't import `ROOT_CONVERSATION_ID` (lint guard,
  1.6). Conversation-wide access has named helpers (`conversationMeta`,
  `metaDraft`, `observeMeta`, `isOriginalBranch`), and run access has
  `currentConversation`. `ChatData` keeps no `Conversation` handle (1.3).
- **Check:** `npm run format:check` fails on the import. Test 2.4.1 sends,
  stops, and watches status on a branch other than 1.

### 2. A fork commit writes `alex.conversation`

The risk: Durable rejects a commit that forks and also writes one of the
parent's `fork: "current"` docs (spec §3.7), and conversation 1's
`alex.conversation` is one. Setting `settled` or the model in the same
commit as a fork fails every branch made from conversation 1.

- **Prevention:** only `switchTo` forks, and it receives `meta` as a
  pre-read value. Its callback writes only `BranchesDoc` and the target's
  agent (`configure`). Never call `metaDraft` inside it.
- **Check:** Durable throws at commit time. Tests 2.4.1, 2.4.2, and 2.4.7
  run every kind of switch (fork, existing, create), so a violation fails
  them.

### 3. Forking from the wrong branch

The risk: forking from the branch the pick was made in, instead of the one
that stores the entry. History is the same, but fork chains grow longer and
tree reads slower.

- **Prevention:** `switchTo` forks from `point.conversationId` and takes no
  source parameter.
- **Check:** none needed beyond test 2.4.10's tree shape. The mistake can't
  be written without changing `switchTo`'s signature.

### 4. A created branch without `cwd`

The risk: before the first message there is no entry to fork, so the branch
is created. It has an empty `pi.agent`, and its tools would run in the
worker's default folder.

- **Prevention:** `agentFor(meta, created)` is the only builder of the
  switched-to branch's agent change.
- **Check:** test 2.4.7 runs a tool on a created branch in a project and
  finds its output in the project folder.

### 5. Branching while a run goes on

The risk: a switch races a send. A run left behind keeps going unseen, and
status, stop, and unread miss it, because they only read the current branch.

- **Prevention:** `assertIdle` runs inside the switching commit, where Durable
  serializes it with sends. The web never checks; it shows the server's
  `conversation_busy` message. Don't add a page-side check: it would only be
  a second, stale copy of the rule.
- **Check:** test 2.4.5.

### 6. Labels change later

The risk: a label derived from later messages, or rewritten on a switch.

- **Prevention:** only `switchTo` writes labels, only when it adds a branch,
  and there is no rename method.
- **Check:** test 2.4.2 sends more messages on the branch and asserts the
  label is unchanged.

### 7. The search cursor skips entries

The risk: moving the cursor page by page, as `catchUp` does today. With
several branches, entry IDs interleave across branches, so a cursor moved to
the end of one branch's page can pass entries of another branch that were
never sent.

- **Prevention:** `through` stays at the starting cursor until the last batch
  of the pass (2.3). Write a comment on `catchUp` saying why.
- **Check:** test 2.4.8 rebuilds the index and finds words from both
  branches.

### 8. The page mixes two branches' transcripts

The risk: a page reuses one `ConversationTranscript` across a switch and
shows entries from both branches.

- **Prevention:** the transcript cache belongs to the branch part of the
  replica, which is created per `Transcript` hold and never reused (1.5).
- **Check:** manual, under [Manual checks](#manual-checks): switch
  branches with history loaded, including after **Load earlier**.

### 9. Reload safety

The risk: state in module scope, lost or duplicated when the chat plugin
reloads.

- **Prevention:** `branches.ts` exports functions only. State lives in
  Durable docs, follows go in `self.follow`, and natives in `self.open`. No
  `import.meta` or top-level `await`. Pass `withoutAbortSignal(ctx)` where a
  method opens a root, as `report` does.
- **Check:** test 2.4.11.

## Manual checks

Run these before commit 3, against a copy of a real home (as in
`docs/storage.md`), on a desktop browser and at phone width:

1. An old conversation opens, shows no **Branches** icon, and `/tree` lists
   its messages.
2. Edit an early message and send: the transcript shows the branch, the icon
   shows 2, and the cost figure didn't drop.
3. Load earlier messages on branch 1, switch to branch 2 and back: no entry
   from the other branch appears.
4. Pick in the tree while a run streams: the picker shows "Stop the
   conversation first" and stays open.
5. Edit, then ✕ on the Cancel bar: back on the previous branch, and the tree
   no longer lists the empty one.
6. Search a word from branch 2 while on branch 1: the hit opens branch 2 at
   that message.

## Before each commit

Follow `AGENTS.md`: update the docs named above, then run `npm run format`,
`npm run format:check`, `npm run typecheck`, `npm test`, and `npm run build`.
For commits 1 and 2, also open a copy of a real home as `docs/storage.md`
describes ("Before you commit a storage change"), and check that an old
conversation, the sidebar, and search still work.
