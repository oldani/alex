import type { Reference } from "@alex/app/v1";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { Conversations } from "@plugins/conversations/contract";
import { Chat, type ConfigureChange } from "@plugins/chat/contract";
import type { ModelSelection, ThinkingLevel } from "@plugins/settings/contract";
import { withContract } from "@/lib/chord";
export type SendMode = "steer" | "followUp";
type Catalog = Extract<Reference<typeof Conversations>, { variant: "owner" }>;
const catalog = <T>(fn: (ref: Catalog) => Promise<T>) =>
  withContract(Conversations, {}, (ref) => {
    if (ref.variant !== "owner") throw new Error("Owner required");
    return fn(ref);
  });
const chat = <T>(id: string, fn: (ref: Reference<typeof Chat>) => Promise<T>) =>
  withContract(Chat, { conversation: id }, fn);
export const createConversation = (input: {
  projectId: string | null;
  model: ModelSelection;
  thinking: ThinkingLevel;
  content: string;
}) =>
  catalog((ref) =>
    ref.create({ ...input, requestId: crypto.randomUUID() }, ctx),
  );
export const getConversation = (id: string) =>
  catalog((ref) => ref.get({ id }, ctx));
export const submit = (id: string, content: string, whenBusy: SendMode) =>
  chat(id, (ref) =>
    ref.send({ content, whenBusy, requestId: crypto.randomUUID() }, ctx),
  );
export const continueRun = (id: string) =>
  chat(id, (ref) => ref.continue({ requestId: crypto.randomUUID() }, ctx));
export const abort = (id: string) => chat(id, (ref) => ref.abort({}, ctx));
export const withdraw = (id: string, submissionId: string) =>
  chat(id, (ref) => ref.withdraw({ submissionId }, ctx));
export const updateConversation = (id: string, change: ConfigureChange) =>
  chat(id, (ref) => ref.configure(change, ctx));
export const deleteConversation = (id: string) =>
  catalog((ref) => ref.delete({ id }, ctx));
export const retryWorker = (id: string) =>
  catalog((ref) => ref.retryWorker({ id }, ctx));
