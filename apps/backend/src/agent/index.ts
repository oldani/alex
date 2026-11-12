import {
  AgentDoc,
  type ConversationView,
  type EntryId,
} from "@earendil-works/pi-durable";
import type { JsonValue } from "@earendil-works/chord/json";
import type { WatchCall, WatchHandle } from "@earendil-works/chord/watch";
import type { Op } from "@earendil-works/chord/delta";
import {
  BACKGROUND_CONTEXT,
  type Context,
} from "@earendil-works/chord/context";
import type { Agent } from "./harness.js";
import { AlexConversationDoc } from "./conversation-doc.js";
import { getConversation } from "./conversations.js";
import { AgentError } from "./errors.js";
import { decodeId } from "./ids.js";
export { openAgent, agentSettings, type Agent } from "./harness.js";
export {
  createConversationService,
  type ConversationService,
} from "./conversations.js";
export type { AlexConversation } from "./conversation-doc.js";

const ALEX_DOC = AlexConversationDoc.definition.kind;

/**
 * The conversation's durable view with its Alex document mounted at `docs["alex.conversation"]`, so one
 * subscription carries everything the conversation page shows. Each document change replaces the
 * (small) Alex document whole.
 */
export async function watchConversation(
  agent: Agent,
  id: string,
  window: { from?: string; min?: number } = {},
  context: Context = BACKGROUND_CONTEXT,
): Promise<WatchHandle<ConversationView>> {
  const { conversation } = await getConversation(agent, id);
  const view = await conversation.watch(context, {
    ...(window.min !== undefined ? { min: window.min } : {}),
    ...(window.from !== undefined
      ? { from: decodeId<EntryId>(window.from) }
      : {}),
  });
  const doc = await agent
    .get()
    .harness.watchDoc(AlexConversationDoc, conversation.id, context)
    .catch(async (error: unknown) => {
      await view.stop();
      throw error;
    });
  if (!doc) {
    await view.stop();
    throw new AgentError("not_found", "Conversation not found");
  }
  let alex = doc.value;
  const merge = (value: ConversationView): ConversationView => ({
    ...value,
    docs: { ...value.docs, [ALEX_DOC]: alex },
  });
  let value = merge(view.value);
  const stop = async () => (await Promise.all([view.stop(), doc.stop()]))[0];
  return {
    get value() {
      return value;
    },
    start(listener) {
      // Both sources call this listener; it only forwards frames, so their order needs no lock.
      const forward = (call: WatchCall<ConversationView>, frame: Context) =>
        listener(call, frame);
      view.start(async (call, frame) => {
        if (call.kind !== "value") return forward(call, frame);
        value = merge(call.value);
        // A folded frame starts with a root replacement; the merged value already includes the ops
        // after it. Views are JSON; durable types their entries as readonly records.
        const ops: readonly Op[] =
          call.ops[0]?.[0] === "r"
            ? [["r", value as unknown as JsonValue]]
            : call.ops;
        await forward({ ...call, value, ops }, frame);
      });
      doc.start(async (call, frame) => {
        if (call.kind !== "value") return forward(call, frame);
        alex = call.value;
        value = merge(value);
        await forward(
          {
            kind: "value",
            value,
            ops: [["s", ["docs", ALEX_DOC], alex]],
            retired: call.retired,
          },
          frame,
        );
      });
    },
    stop,
    // Either source ending ends the subscription.
    closed: Promise.race([view.closed, doc.closed]).then(async (end) => {
      await stop();
      return end;
    }),
  };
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
