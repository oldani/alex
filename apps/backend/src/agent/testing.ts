/** Low-level fixtures for storage/socket tests; production only creates with the first input. */
import {
  BACKGROUND_CONTEXT,
  type Context,
} from "@earendil-works/chord/context";
import type { ConversationId } from "@earendil-works/pi-durable";
import {
  AlexConversationDoc,
  type AlexConversation,
} from "./conversation-doc.js";
import type { Agent } from "./harness.js";
import { decodeId } from "./index.js";
export { openAgent, listConversations, watchConversation } from "./index.js";

export async function createConversation(
  agent: Agent,
  options: {
    cwd: string;
    meta: AlexConversation;
    model?: { provider: string; modelId: string };
  },
  context: Context = BACKGROUND_CONTEXT,
) {
  const conversation = await agent.get().harness.createConversation(
    {
      ownership: { kind: "ownerless" },
      agent: {
        cwd: options.cwd,
        ...(options.model ? { model: options.model } : {}),
      },
      init: async (tx, id) => {
        Object.assign(await tx.doc(AlexConversationDoc, id), options.meta);
      },
    },
    context,
  );
  return { id: String(conversation.id) };
}
export async function submitInput(
  agent: Agent,
  id: string,
  content: string,
  context: Context = BACKGROUND_CONTEXT,
) {
  const conversation = await agent
    .get()
    .harness.conversation(decodeId<ConversationId>(id), context);
  if (!conversation) throw new Error("Missing test conversation");
  return (await conversation.submit({ type: "input", content }, context)).wait(
    context,
  );
}
