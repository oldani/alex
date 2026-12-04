// Adapted from pi/apps/p2/plugins/tree/worker.ts (MIT).
// The conversation's branches: the tree of their messages, and the one commit that changes the current branch.
import {
  AssistantEntry,
  configure,
  InboxDoc,
  LiveDoc,
  type AgentChange,
  type ConversationId,
  type ConversationRecord,
  type Cursor,
  type EntryId,
  type EntryRecord,
  type CommitPublication,
  type Conversation,
  type Harness,
  type Tx,
  type UsageState,
} from "@earendil-works/pi-durable";
import type { Context } from "@earendil-works/chord/context";
import { domainError, invalid } from "@alex/app/v1";
import {
  BranchesDoc,
  branchesOf,
  conversationMeta,
  currentConversation,
  isOriginalBranch,
  type BranchesState,
  type ConversationMeta,
} from "@alex/app/v1/worker";
import { PREVIEW_LENGTH, type BranchTree, type TreeNode } from "./contract.ts";

/** The entry kind a sent message is placed as (the chat worker's). */
const USER_ENTRY = "alex.user";
/** Entries per page when walking a branch. */
const PAGE = 500;
const OWNERLESS = { ownership: { kind: "ownerless" } } as const;

/**
 * A message the tree shows and a pick accepts: a typed user message (resets and compaction summaries carry user
 * messages no one typed), or a turn's final answer (text and no tool call: a mid-turn pick would cut a call from its
 * result).
 */
function roleOf(entry: EntryRecord): TreeNode["role"] | undefined {
  const message = entry.model?.[0];
  if (
    (entry.kind === USER_ENTRY || entry.kind === "pi.user") &&
    entry.head === undefined &&
    message?.role === "user"
  )
    return "user";
  if (
    AssistantEntry.is(entry) &&
    message?.role === "assistant" &&
    message.content.some((part) => part.type === "text" && part.text.trim()) &&
    !message.content.some((part) => part.type === "toolCall")
  )
    return "assistant";
  return undefined;
}

/** A user message's or an answer's text parts. */
function textOf(entry: EntryRecord): string {
  const message = entry.model?.[0];
  if (!message || message.role === "toolResult") return "";
  const content = message.content;
  return typeof content === "string"
    ? content
    : content
        .flatMap((part) => (part.type === "text" ? [part.text] : []))
        .join("\n");
}

/** Text on one line, trimmed, at most `PREVIEW_LENGTH` characters. */
const oneLine = (text: string) =>
  text.replace(/\s+/g, " ").trim().slice(0, PREVIEW_LENGTH);

/**
 * Refuses a switch while the current branch runs or has queued input: only the current branch runs, so status, stop,
 * and unread would miss a run left behind. Reads only, inside the switching commit, where Durable serializes it with
 * sends.
 */
async function assertIdle(tx: Tx, current: ConversationId) {
  const live = await tx.doc(LiveDoc, current);
  const inbox = await tx.doc(InboxDoc, current);
  if (live.run || inbox.items.some((item) => item.mode !== "write"))
    throw domainError("conversation_busy", "Stop the conversation first");
}

/** Whether a branch has no entries of its own (conversation 1 never counts as empty). */
async function isEmpty(tx: Tx, id: ConversationId) {
  if (isOriginalBranch(id)) return false;
  return (
    (await tx.latestEntryId(id)) === (await tx.conversation(id))?.parent?.at
  );
}

/** A branch's own entries (after its fork point), in ID order, page by page. */
async function* ownEntries(
  durable: Harness,
  record: ConversationRecord,
  context: Context,
) {
  const conversation = await durable.conversation(record.id, context);
  if (!conversation) return;
  let cursor: Cursor | undefined;
  do {
    const page = await conversation.entries(
      {
        minEntryId: ((record.parent?.at ?? 0) + 1) as EntryId,
        order: "ascending",
      },
      PAGE,
      cursor,
      context,
    );
    yield* page.items;
    cursor = page.next;
  } while (cursor !== undefined);
}

/** The listed branches' records, in ID order: a fork is created after its parent. */
async function listedRecords(durable: Harness, context: Context) {
  const state = await branchesOf(durable, context);
  const records = await durable.commit(async (tx) => {
    const found: ConversationRecord[] = [];
    for (const { conversation } of state.branches) {
      const record = await tx.conversation(conversation as ConversationId);
      if (record) found.push(record);
    }
    return found;
  }, context);
  return { state, records: records.sort((a, b) => a.id - b.id) };
}

/** The messages of every listed branch, each hung below the node its branch continues from. */
export async function readTree(
  durable: Harness,
  context: Context,
): Promise<BranchTree> {
  const { state, records } = await listedRecords(durable, context);
  const parents = new Map(records.map((record) => [record.id, record.parent]));
  /** Each branch's own nodes, in order. */
  const own = new Map<number, number[]>();
  /** The last node at or before `at` on `id`'s line: its own nodes, then its parent's up to the fork point. */
  const lastOn = (id: number, at: number): number | null => {
    const found = (own.get(id) ?? []).filter((node) => node <= at).at(-1);
    if (found !== undefined) return found;
    const parent = parents.get(id as ConversationId);
    return parent
      ? lastOn(parent.conversationId, Math.min(at, parent.at))
      : null;
  };
  const nodes: TreeNode[] = [];
  for (const record of records) {
    const mine: number[] = [];
    let previous = record.parent
      ? lastOn(record.parent.conversationId, record.parent.at)
      : null;
    for await (const entry of ownEntries(durable, record, context)) {
      const role = roleOf(entry);
      const text = role && oneLine(textOf(entry));
      if (!role || !text) continue;
      nodes.push({
        entry: String(entry.id),
        parent: previous === null ? null : String(previous),
        branch: String(record.id),
        role,
        text,
      });
      mine.push(entry.id);
      previous = entry.id;
    }
    own.set(record.id, mine);
  }
  const position = lastOn(state.current, Number.MAX_SAFE_INTEGER);
  return {
    nodes: nodes.sort((a, b) => Number(a.entry) - Number(b.entry)),
    branches: state.branches.map(({ conversation, label }) => ({
      id: String(conversation),
      label,
    })),
    current: String(state.current),
    position: position === null ? null : String(position),
  };
}

/** A branch change: to a listed branch, to a fork at `point`, or to a new conversation before the first message. */
type Switch =
  | { kind: "existing"; branch: ConversationId }
  | { kind: "fork"; point: EntryRecord; label: string }
  | { kind: "create"; label: string };

/** What a switch did: the current branch after it. */
export type Switched = { branch: string };

/**
 * The one commit that changes the current branch. `decide` reads the listed branches in that commit and plans the
 * change (`undefined`: nothing changes, nothing is checked); then the busy check, dropping the branch left when it is
 * empty, the fork or creation with its label, the conversation-wide model, and the switch commit together, so a
 * concurrent send or switch is always seen. `meta` is read before it: a commit that forks may not write the parent's
 * `alex.conversation`.
 */
async function switchTo(
  durable: Harness,
  decide: (
    tx: Tx,
    state: BranchesState,
  ) => Promise<Switch | undefined> | Switch | undefined,
  meta: ConversationMeta,
  context: Context,
): Promise<Switched> {
  return durable.commit(async (tx) => {
    const state = await tx.doc(BranchesDoc);
    const current = state.current as ConversationId;
    const change = await decide(tx, state);
    if (!change) return { branch: String(current) };
    await assertIdle(tx, current);
    if (await isEmpty(tx, current))
      state.branches = state.branches.filter(
        (branch) => branch.conversation !== current,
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
    return { branch: String(target) };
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

async function requireMeta(durable: Harness, context: Context) {
  const meta = await conversationMeta(durable, context);
  if (!meta) throw new Error("Metadata missing");
  return meta;
}

const listed = (state: BranchesState, id: number) =>
  state.branches.some((branch) => branch.conversation === id);

/**
 * Continues at `entry` with pi's rules: before a user message (its text comes back, for the composer), after an
 * answer. A listed branch already ending there is reused, the current one first; otherwise a fork of the branch that
 * stores the point, or a new conversation before the first message. The entry and the one before it never change, so
 * they are read first; everything the branches decide is read in the switching commit.
 */
export async function navigate(
  durable: Harness,
  entry: EntryId,
  context: Context,
): Promise<Switched & { text: string | null }> {
  const chosen = await durable.commit((tx) => tx.entry(entry), context);
  if (!chosen) throw invalid("args", "Unknown message");
  const role = roleOf(chosen);
  if (!role) throw invalid("args", "Only messages can be picked");
  const storing = await durable.conversation(chosen.conversationId, context);
  if (!storing) throw invalid("args", "Unknown message");
  const point =
    role === "user"
      ? (
          await storing.entries(
            { maxEntryId: (entry - 1) as EntryId },
            1,
            undefined,
            context,
          )
        ).items[0]
      : chosen;
  const label = oneLine(textOf(chosen));
  const switched = await switchTo(
    durable,
    async (tx, state): Promise<Switch | undefined> => {
      if (!listed(state, chosen.conversationId))
        throw invalid("args", "Unknown message");
      const current = state.current as ConversationId;
      const order = [
        current,
        ...state.branches
          .map((branch) => branch.conversation as ConversationId)
          .filter((id) => id !== current),
      ];
      for (const id of order)
        if ((await tx.latestEntryId(id)) === point?.id)
          return id === current ? undefined : { kind: "existing", branch: id };
      return point ? { kind: "fork", point, label } : { kind: "create", label };
    },
    await requireMeta(durable, context),
    context,
  );
  return { ...switched, text: role === "user" ? textOf(chosen) : null };
}

/** Continues at the end of the listed branch `branch`. */
export async function select(
  durable: Harness,
  branch: ConversationId,
  context: Context,
): Promise<Switched> {
  return switchTo(
    durable,
    (_tx, state) => {
      if (!listed(state, branch))
        throw domainError("branch_not_found", "Branch not found");
      return branch === state.current
        ? undefined
        : { kind: "existing", branch };
    },
    await requireMeta(durable, context),
    context,
  );
}

/** The branch that runs, read at each use: switching changes it. */
export async function runningBranch(durable: Harness, context: Context) {
  const id = await currentConversation(durable, context);
  const conversation = await durable.conversation(id, context);
  if (!conversation) throw new Error("Conversation missing");
  return conversation;
}

/** What `onCurrentBranch` runs inside the current branch's commit. */
export type OnCurrent<T> = (
  tx: Tx,
  conversation: Conversation,
  state: Readonly<BranchesState>,
) => Promise<T>;

/**
 * Runs `fn` in one commit on the current branch, checked inside that commit: a switch that committed after the
 * branch was read sends the commit around again, so nothing is ever admitted to a branch that is no longer current.
 */
export async function onCurrentBranch<T>(
  durable: Harness,
  context: Context,
  fn: OnCurrent<T>,
): Promise<T> {
  for (;;) {
    const conversation = await runningBranch(durable, context);
    const result = await conversation.commit(async (tx) => {
      const state = await tx.doc(BranchesDoc);
      if (state.current !== conversation.id) return { stale: true as const };
      return {
        stale: false as const,
        value: await fn(tx, conversation, state),
      };
    }, context);
    if (!result.stale) return result.value;
  }
}

/** A submission already admitted for `requestId` on any branch: a retry after a switch is the same request. */
export async function admitted(
  tx: Tx,
  state: Readonly<BranchesState>,
  requestId: string,
) {
  for (const { conversation } of state.branches) {
    const found = await tx.submissionByRequest(
      conversation as ConversationId,
      requestId,
    );
    if (found) return found;
  }
  return undefined;
}

/** The store's spend over every branch, as the composer shows it. */
function totals(usage: UsageState) {
  return Object.values(usage.models).reduce(
    (total, model) => ({
      tokens: total.tokens + model.totalTokens,
      cost: total.cost + model.cost.total,
    }),
    { tokens: 0, cost: 0 },
  );
}

/** Whether a commit changed a document of `kind`. */
const changes = (publication: CommitPublication, kind: string) =>
  publication.changes.some(
    (change) => change.type === "document" && change.record.kind === kind,
  );

/**
 * Usage and branches, read now and again after each commit that changes them, in order. An absent `alex.branches`
 * can't be observed as a document, so both follow the store's commits. Resolves once the branches are read, with the
 * observation to detach.
 */
export async function followUsageAndBranches(
  durable: Harness,
  context: Context,
  on: {
    usage(value: { tokens: number; cost: number }): void;
    branches(value: BranchesState): void;
  },
) {
  let reads = Promise.resolve();
  const read = (fn: () => Promise<void>) => {
    reads = reads.then(fn).catch((error) => {
      if (!context.abortSignal?.aborted)
        console.error("chat: reading usage or branches failed", error);
    });
    return reads;
  };
  const readUsage = () =>
    read(async () => on.usage(totals(await durable.usage(context))));
  const readBranches = () =>
    read(async () => on.branches(await branchesOf(durable, context)));
  const observation = durable.observeCommits({
    advance: (publication) => {
      if (changes(publication, "pi.usage")) void readUsage();
      if (changes(publication, BranchesDoc.definition.kind))
        void readBranches();
    },
    end: () => {},
  });
  void readUsage();
  await readBranches();
  return observation;
}
