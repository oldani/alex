// Legacy agent test metadata. Server/route fixtures were removed in phase 2.
import type { AlexConversation } from "../agent/conversation-doc.ts";
export function testMeta(title: string): AlexConversation {
  return {
    title,
    titleSource: "auto",
    projectId: null,
    scratch: false,
    settled: false,
    deletedAt: null,
    createdAt: Date.now(),
  };
}
