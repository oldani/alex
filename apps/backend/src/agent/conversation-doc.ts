import { defineDoc } from "@earendil-works/pi-durable";
import type { ConversationMeta } from "@alex/protocol";
export type AlexConversation = ConversationMeta;
export const AlexConversationDoc = defineDoc<AlexConversation>({
  kind: "alex.conversation",
  version: 1,
  scope: "conversation",
  history: "latest",
  fork: "current",
  initial: () => ({
    title: "",
    projectId: null,
    scratch: false,
    settled: false,
    deletedAt: null,
    createdAt: 0,
  }),
  checkpointWhen: () => true,
});
