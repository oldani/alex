import { Conversations } from "@plugins/conversations/contract";
import {
  Chat,
  type UpdateConversationBody,
  type SubmitBody,
  type UserContent,
} from "@plugins/chat/contract";
import type { ModelSelection, ThinkingLevel } from "@plugins/settings/contract";
import { withContract } from "@/lib/chord";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
const catalog = <T>(
  fn: (
    ref: Extract<
      import("@alex/app/v1").Reference<typeof Conversations>,
      { variant: "owner" }
    >,
  ) => Promise<T>,
) =>
  withContract(Conversations, {}, (ref) => {
    if (ref.variant !== "owner") throw new Error("Owner required");
    return fn(ref);
  });
const chat = <T>(
  id: string,
  fn: (ref: import("@alex/app/v1").Reference<typeof Chat>) => Promise<T>,
) => withContract(Chat, { conversation: id }, fn);
export const createConversation = (input: {
  projectId: string | null;
  model: ModelSelection;
  thinking: ThinkingLevel;
  content: UserContent;
}) =>
  catalog((ref) =>
    ref.create({ ...input, requestId: crypto.randomUUID() }, ctx),
  );
export const submit = (id: string, input: Omit<SubmitBody, "requestId">) =>
  chat(id, (ref) =>
    ref.send(
      {
        content: input.content,
        whenBusy: input.mode,
        requestId: crypto.randomUUID(),
      },
      ctx,
    ),
  );
export const continueRun = (id: string) =>
  chat(id, (ref) => ref.continue({ requestId: crypto.randomUUID() }, ctx));
export const abort = (id: string) => chat(id, (ref) => ref.abort({}, ctx));
export const withdraw = (id: string, submissionId: string) =>
  chat(id, (ref) => ref.withdraw({ submissionId }, ctx));
export const updateConversation = (id: string, input: UpdateConversationBody) =>
  chat(id, (ref) => ref.configure(input, ctx));
export const deleteConversation = (id: string) =>
  catalog((ref) => ref.delete({ id }, ctx));
export const retryWorker = (id: string) =>
  catalog((ref) => ref.retryWorker({ id }, ctx));
