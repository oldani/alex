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
  arr,
  opt,
  nullable,
  oneOf,
  union,
  lit,
  unknown,
  thinkingSchema,
  conversationHost,
  type Schema,
  type Static,
} from "@alex/app/v1";
export const modelSchema = obj({
  provider: str({ min: 1 }),
  modelId: str({ min: 1 }),
});
export const contentSchema = union([
  str({ min: 1, max: 1_000_000 }),
  arr(
    union([
      obj({ type: lit("text"), text: str() }),
      obj({ type: lit("image"), data: str(), mimeType: str() }),
    ]),
    { minItems: 1 },
  ),
]);
export type UpdateConversationBody = Static<typeof configureSchema>;
export type SubmitBody = {
  content: UserContent;
  mode: "steer" | "followUp";
  requestId: string;
};
export type UserContent = Static<typeof contentSchema>;
export const metaSchema = obj({
  title: str(),
  titleSource: oneOf(["auto", "user"]),
  settled: bool(),
  model: modelSchema,
  thinking: thinkingSchema,
  cwd: str(),
  projectId: nullable(str()),
  scratch: bool(),
});
export type ChatMeta = Static<typeof metaSchema>;
export const viewSchema = unknown() as Schema<ConversationView>;
export const entriesQuery = obj({
  min: opt(str()),
  max: opt(str()),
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
export const statsSchema = obj({ contextTokens: num(), cost: num() });
const state = { view: viewSchema, meta: metaSchema, stats: statsSchema };
const methods = {
  send: method(
    obj({
      content: contentSchema,
      requestId: str({ min: 1, max: 200 }),
      whenBusy: opt(oneOf(["steer", "followUp"])),
    }),
    obj({ submissionId: str() }),
  ),
  entries: method(entriesQuery, entriesPage),
  withdraw: method(obj({ submissionId: str({ pattern: "^[1-9][0-9]*$" }) })),
  abort: method(obj({})),
  continue: method(
    obj({ requestId: str({ min: 1, max: 200 }) }),
    obj({ submissionId: str() }),
  ),
  configure: method(configureSchema, metaSchema),
};
export const Conversation = local("alex.chat-conversation", {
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
