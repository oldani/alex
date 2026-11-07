import { AgentDoc } from "@earendil-works/pi-durable";
import {
  BACKGROUND_CONTEXT,
  type Context,
} from "@earendil-works/chord/context";
import type {
  ConversationId,
  EntryId,
  ConversationWindow,
} from "@earendil-works/pi-durable";
import type { ConversationMeta } from "@alex/protocol";
import { AlexConversationDoc } from "./conversation-doc.js";
import { AgentError } from "./errors.js";
import type { Agent } from "./harness.js";
export { openAgent, type Agent } from "./harness.js";
export type { AlexConversation } from "./conversation-doc.js";

function decodeId<I extends ConversationId | EntryId>(value: string): I {
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value)))
    throw new AgentError("invalid_id", "Invalid ID");
  // Durable 1.5.0 exposes numeric brands but no public ID decoder.
  return Number(value) as I;
}
export async function createConversation(
  agent: Agent,
  options: {
    cwd: string;
    meta: ConversationMeta;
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
async function getConversation(agent: Agent, id: string, context: Context) {
  const harness = agent.get().harness;
  const conversationId = decodeId<ConversationId>(id);
  const meta = await harness.snapshot(
    AlexConversationDoc,
    conversationId,
    context,
  );
  const conversation =
    meta && meta.deletedAt === null
      ? await harness.conversation(conversationId, context)
      : undefined;
  if (!conversation)
    throw new AgentError("not_found", "Conversation not found");
  return conversation;
}
export async function watchConversation(
  agent: Agent,
  id: string,
  window: { from?: string; min?: number } = {},
  context: Context = BACKGROUND_CONTEXT,
) {
  const bounds: ConversationWindow = {
    ...(window.min !== undefined ? { min: window.min } : {}),
    ...(window.from !== undefined
      ? { from: decodeId<EntryId>(window.from) }
      : {}),
  };
  return (await getConversation(agent, id, context)).watch(context, bounds);
}
/** All persisted cwd references, including hidden/deleted conversations, for crash cleanup. */
export async function conversationPaths(agent: Agent) {
  const harness = agent.get().harness;
  const paths: string[] = [];
  let cursor: import("@earendil-works/pi-durable").Cursor | undefined;
  do {
    const page = await harness.commit(
      (tx) => tx.scanConversations({}, 200, cursor),
      BACKGROUND_CONTEXT,
    );
    for (const { id } of page.items) {
      const state = await harness.snapshot(AgentDoc, id, BACKGROUND_CONTEXT);
      if (state?.cwd) paths.push(state.cwd);
    }
    cursor = page.next;
  } while (cursor);
  return paths;
}
export const listConversations = (agent: Agent) => agent.get().index.list();
export const observeConversations = (agent: Agent, listener: () => void) =>
  agent.get().index.subscribe(listener);
export async function submitInput(
  agent: Agent,
  id: string,
  content: string,
  context: Context = BACKGROUND_CONTEXT,
) {
  const submission = await (await getConversation(agent, id, context)).submit(
    { type: "input", content },
    context,
  );
  return submission.wait(context);
}
