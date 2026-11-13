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
  oneOf,
  unknown,
  thinkingSchema,
  conversationHost,
  modelSchema,
  contentSchema,
  metaSchema,
  type Schema,
  type Static,
} from "@alex/app/v1";
const entryId = str({ pattern: "^[1-9][0-9]*$" });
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
export const statsSchema = obj({ contextTokens: num(), cost: num() });
const commentId = str({
  pattern:
    "^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$",
});
/** A review comment quotes at most this many lines, of at most `MAX_QUOTE_CHARS`. */
export const MAX_COMMENT_LINES = 20;
export const MAX_QUOTE_CHARS = 8000;
export const MAX_COMMENTS = 100;
export const reviewComment = obj({
  id: commentId,
  path: str({ min: 1, max: 4096 }),
  view: oneOf(["diff", "file"]),
  side: oneOf(["additions", "deletions"]),
  start: int({ min: 1 }),
  end: int({ min: 1 }),
  quote: str({ max: MAX_QUOTE_CHARS }),
  text: str({ min: 1, max: 4000, pattern: "\\S" }),
  createdAt: int({ min: 0 }),
});
export type ReviewComment = Static<typeof reviewComment>;
export const sentDraft = obj({
  text: str({ max: 1_000_000 }),
  comments: arr(commentId),
});
export type SentDraft = Static<typeof sentDraft>;
const commentMethods = {
  addComment: method(reviewComment),
  updateComment: method(
    obj({ id: commentId, text: str({ min: 1, max: 4000, pattern: "\\S" }) }),
  ),
  removeComment: method(obj({ id: commentId })),
};
/** The composer's unsent text and review comments, shared by every device. */
export const draftSchema = obj({
  text: str({ max: 1_000_000 }),
  comments: arr(reviewComment),
  updatedAt: int(),
});
export type ChatDraft = Static<typeof draftSchema>;
const state = {
  view: viewSchema,
  meta: metaSchema,
  stats: statsSchema,
  draft: draftSchema,
};
const methods = {
  ...commentMethods,
  send: method(
    obj({
      content: contentSchema,
      requestId: str({ min: 1, max: 200 }),
      whenBusy: opt(oneOf(["steer", "followUp"])),
      draft: opt(sentDraft),
    }),
    obj({ submissionId: entryId }),
  ),
  entries: method(entriesQuery, entriesPage),
  withdraw: method(obj({ submissionId: entryId })),
  /** Stops the run; queued inputs are withdrawn and their texts returned, for the composer. */
  stop: method(obj({}), obj({ restored: arr(str()) })),
  continue: method(
    obj({ requestId: str({ min: 1, max: 200 }) }),
    obj({ submissionId: entryId }),
  ),
  configure: method(configureSchema, metaSchema),
  /** Saves the composer's text (the page debounces it); sending clears it. */
  saveDraft: method(obj({ text: str({ max: 1_000_000 }) })),
};
/** Every `Chat` method, in one place for its variants. */
export const CHAT_METHODS = Object.keys(methods) as (keyof typeof methods)[];
/** The worker's persisted draft document (a host-lifetime object: one per conversation's worker). */
export const DraftData = local("alex.chat-draft", {
  version: 1,
  params: {},
  members: {
    draft: draftSchema,
    ...commentMethods,
    save: method(obj({ text: str({ max: 1_000_000 }) })),
    /** Clears the draft only if it still is `text` (the text just sent): newer edits survive. */
    clearSent: method(sentDraft),
  },
});
/** The worker's root conversation, shared by every `Chat` holder. */
export const ChatData = local("alex.chat-conversation", {
  version: 1,
  params: { conversation: str() },
  members: { ...state, ...methods },
});
export const Chat = remote("alex.chat", {
  version: 1,
  params: { conversation: str() },
  hostAddress: conversationHost,
  variants: { owner: { state, methods } },
});
