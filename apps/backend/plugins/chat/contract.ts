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
const state = { view: viewSchema, meta: metaSchema, stats: statsSchema };
const methods = {
  send: method(
    obj({
      content: contentSchema,
      requestId: str({ min: 1, max: 200 }),
      whenBusy: opt(oneOf(["steer", "followUp"])),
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
};
/** Every `Chat` method, in one place for its variants. */
export const CHAT_METHODS = Object.keys(methods) as (keyof typeof methods)[];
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
