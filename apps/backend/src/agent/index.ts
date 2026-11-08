import { AgentDoc, type EntryId } from "@earendil-works/pi-durable";
import {
  BACKGROUND_CONTEXT,
  type Context,
} from "@earendil-works/chord/context";
import type { Agent } from "./harness.js";
import { getConversation } from "./conversations.js";
import { decodeId } from "./ids.js";
export { openAgent, agentSettings, type Agent } from "./harness.js";
export {
  createConversationService,
  type ConversationService,
} from "./conversations.js";
export type { AlexConversation } from "./conversation-doc.js";

export async function watchConversation(
  agent: Agent,
  id: string,
  window: { from?: string; min?: number } = {},
  context: Context = BACKGROUND_CONTEXT,
) {
  const { conversation } = await getConversation(agent, id);
  return conversation.watch(context, {
    ...(window.min !== undefined ? { min: window.min } : {}),
    ...(window.from !== undefined
      ? { from: decodeId<EntryId>(window.from) }
      : {}),
  });
}
/** The cwd of every live scratch conversation, so the boot sweep keeps their folders. */
export async function scratchPaths(agent: Agent) {
  const { harness, index } = agent.get();
  const paths: string[] = [];
  for (const id of index.scratchIds()) {
    const state = await harness.snapshot(AgentDoc, id, BACKGROUND_CONTEXT);
    if (state?.cwd) paths.push(state.cwd);
  }
  return paths;
}
export const listConversations = (agent: Agent) => agent.get().index.list();
export const observeConversations = (agent: Agent, listener: () => void) =>
  agent.get().index.subscribe(listener);
