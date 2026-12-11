import type { ConversationView, EntryRecord } from "@earendil-works/pi-durable";
import {
  remote,
  local,
  method,
  obj,
  str,
  num,
  bool,
  int,
  opt,
  arr,
  nullable,
  oneOf,
  unknown,
  thinkingSchema,
  conversationHost,
  modelSchema,
  contentSchema,
  metaSchema,
  type Schema,
  type Static,
  requestIdSchema,
  type ConversationId,
  UUIDV7,
} from "@alex/app/v1";
const entryId = str({ pattern: "^[1-9][0-9]*$" });
/** A branch: a Durable conversation ID in the worker's store, as a decimal string. */
const branchId = entryId;
export const viewSchema = unknown() as Schema<ConversationView>;
export const entriesQuery = obj({
  min: opt(entryId),
  max: opt(entryId),
  order: opt(oneOf(["ascending", "descending"])),
  limit: opt(int({ min: 1, max: 500 })),
});
export type EntriesQuery = Static<typeof entriesQuery>;
export const entriesPage = unknown() as Schema<{
  items: readonly EntryRecord[];
  next?: string;
}>;
export const configureSchema = obj({
  model: opt(modelSchema),
  thinking: opt(thinkingSchema),
  title: opt(str({ min: 1, max: 160, pattern: "\\S" })),
  settled: opt(bool()),
});
export type ConfigureChange = Static<typeof configureSchema>;
/** The whole conversation's usage: every branch's spend. */
export const statsSchema = obj({ tokens: num(), cost: num() });
/** One branch's active context. */
export const contextSchema = obj({ contextTokens: num() });
/** The conversation's branches and the current one (where the next message goes). */
export const branchesSchema = obj({
  current: branchId,
  branches: arr(obj({ id: branchId, label: nullable(str()) })),
});
export type ChatBranches = Static<typeof branchesSchema>;
/** What a branch change did: the current branch after it. */
const switched = { branch: branchId };
/** At most this many characters of a tree node's text or a branch label. */
export const PREVIEW_LENGTH = 200;
/** A message in the tree: a user message or a turn's final answer, on one line. */
export const nodeSchema = obj({
  entry: entryId,
  /** The node before it on its line; null for the first message. */
  parent: nullable(entryId),
  /** The branch whose own entries hold it. */
  branch: branchId,
  role: oneOf(["user", "assistant"]),
  /** One line, at most `PREVIEW_LENGTH` characters. */
  text: str(),
});
export type TreeNode = Static<typeof nodeSchema>;
export const treeSchema = obj({
  /** In entry ID order: a parent always comes first. */
  nodes: arr(nodeSchema),
  branches: arr(obj({ id: branchId, label: nullable(str()) })),
  current: branchId,
  /** The current branch's last node: where the next message continues; null before the first message. */
  position: nullable(entryId),
});
export type BranchTree = Static<typeof treeSchema>;
/** The composer's unsent text, shared by every device; `updatedAt` 0 before any save. */
export const draftSchema = obj({
  text: str({ max: 1_000_000 }),
  updatedAt: int(),
});
export type ChatDraft = Static<typeof draftSchema>;
/** A comment's ID: a UUIDv7 the page makes, so a retried add replaces instead of adding twice. */
const commentId = str({ pattern: UUIDV7 });
/** The owner's comment on lines of a file or diff in the conversation's folder, sent with a later message. */
export const reviewComment = obj({
  id: commentId,
  path: str({ min: 1, max: 4096 }),
  /** Where the lines were read: a file on disk, an uncommitted diff, or a commit's diff. */
  view: oneOf(["file", "diff"]),
  stage: nullable(oneOf(["staged", "unstaged"])),
  commit: nullable(str({ pattern: "^[0-9a-f]{7,64}$" })),
  /** `deletions`: lines on the old side of a diff. Files use `additions`. */
  side: oneOf(["additions", "deletions"]),
  start: int({ min: 1 }),
  end: int({ min: 1 }),
  /** The commented lines as they were, to find them again and to send. */
  quote: str({ max: 8000 }),
  /** Empty: a citation, sent as context without a remark. */
  text: str({ max: 4000 }),
  createdAt: int({ min: 0 }),
});
export type ReviewComment = Static<typeof reviewComment>;
export const commentsSchema = obj({
  comments: arr(reviewComment, { maxItems: 200 }),
});
export type ChatComments = Static<typeof commentsSchema>;
const commentEdit = obj({ id: commentId, text: str({ max: 4000 }) });
/** A comment as a message sent it: removed only while it still has this text, so a newer edit survives. */
const sentComments = arr(commentEdit, { maxItems: 200 });
const state = {
  meta: metaSchema,
  stats: statsSchema,
  draft: draftSchema,
  /** The owner's unsent comments, shared by every device; sending them with a message clears them. */
  comments: commentsSchema,
  branches: branchesSchema,
};
const methods = {
  send: method(
    obj({
      content: contentSchema,
      requestId: requestIdSchema,
      whenBusy: opt(oneOf(["steer", "followUp"])),
      /** The comments this message carries: cleared once it is admitted, also by a retry. */
      comments: opt(sentComments),
      /** What the owner typed, when `content` adds comments to it: the draft is cleared against this. */
      typed: opt(str({ max: 1_000_000 })),
    }),
    obj({ submissionId: entryId }),
  ),
  withdraw: method(obj({ submissionId: entryId })),
  /** Stops the run; queued inputs are withdrawn and their texts returned, for the composer. */
  stop: method(obj({}), obj({ restored: arr(str()) })),
  continue: method(
    obj({ requestId: requestIdSchema }),
    obj({ submissionId: entryId }),
  ),
  configure: method(configureSchema, metaSchema),
  /** Saves the composer's text (the page debounces it); sending clears it. */
  saveDraft: method(obj({ text: str({ max: 1_000_000 }) })),
  /** Adds a comment, or replaces the one with its ID (a retried add). */
  addComment: method(reviewComment),
  updateComment: method(commentEdit),
  removeComment: method(obj({ id: commentId })),
  /** Every listed branch's messages, read when asked (no live updates). */
  tree: method(obj({}), treeSchema),
  /** Continues at `entry` with pi's rules; `text` is the picked user message's, for the composer. */
  navigate: method(
    obj({ entry: entryId }),
    obj({ ...switched, text: nullable(str()) }),
  ),
  /** Continues at the end of a listed branch. */
  select: method(obj({ branch: branchId }), obj(switched)),
};
/** Every `Chat` method, in one place for its variants. */
export const CHAT_METHODS = Object.keys(methods) as (keyof typeof methods)[];
/** The worker's persisted draft document (a host-lifetime object: one per conversation's worker). */
export const DraftData = local("alex.chat-draft", {
  version: 1,
  params: {},
  members: {
    draft: draftSchema,
    save: method(obj({ text: str({ max: 1_000_000 }) })),
    /** Clears the draft only if it still is `text` (the text just sent): newer edits survive. */
    clearSent: method(obj({ text: str({ max: 1_000_000 }) })),
  },
});
/** The worker's persisted comments (one per conversation's worker). Unknown IDs are ignored. */
export const CommentData = local("alex.chat-comments", {
  version: 2,
  params: {},
  members: {
    comments: commentsSchema,
    add: method(reviewComment),
    update: method(commentEdit),
    remove: method(obj({ id: commentId })),
    /** Removes the comments a sent message carried, each only while its text is still the one sent. */
    clearSent: method(obj({ comments: sentComments })),
  },
});
/** The conversation in the worker, shared by every `Chat` holder: conversation-wide state and methods. */
export const ChatData = local("alex.chat-conversation", {
  version: 3,
  params: { conversation: str<ConversationId>() },
  members: { ...state, ...methods },
});
export const Chat = remote("alex.chat", {
  // 4: a new base (ticks replaced variants; older versions are refused, their pages reload).
  version: 4,
  params: { conversation: str<ConversationId>() },
  hostAddress: conversationHost,
  state,
  methods,
});
const transcriptState = { view: viewSchema, context: contextSchema };
const transcriptMethods = { entries: method(entriesQuery, entriesPage) };
/** One branch's transcript in the worker, shared by every holder of it. */
export const TranscriptData = local("alex.chat-transcript", {
  version: 1,
  params: { branch: str() },
  members: { ...transcriptState, ...transcriptMethods },
});
/** One branch's transcript: its live view, its context size, and its history in pages. */
export const Transcript = remote("alex.transcript", {
  // 2: a new base (ticks replaced variants; older versions are refused, their pages reload).
  version: 2,
  params: { conversation: str<ConversationId>(), branch: branchId },
  hostAddress: conversationHost,
  state: transcriptState,
  methods: transcriptMethods,
});
