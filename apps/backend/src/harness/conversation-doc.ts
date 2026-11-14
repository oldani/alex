import { defineDoc } from "@earendil-works/pi-durable";
import type { ChatMeta } from "#src/app/v1/input.ts";
export type ConversationMeta = ChatMeta & { titleAttempted?: boolean };
/** Written from `WorkerInit.meta` when the root conversation is created; `initial` is never read before that. */
export const ConversationDoc = defineDoc<ConversationMeta>({
  kind: "alex.conversation",
  version: 1,
  scope: "conversation",
  history: "latest",
  fork: "current",
  initial: () => ({
    title: "New conversation",
    titleSource: "auto",
    settled: false,
    model: { provider: "", modelId: "" },
    thinking: "off",
    cwd: "",
    projectId: null,
    scratch: true,
  }),
  checkpointWhen: () => true,
});
