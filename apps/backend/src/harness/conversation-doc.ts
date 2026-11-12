import { defineDoc } from "@earendil-works/pi-durable";
import type { ChatMeta } from "../../plugins/chat/contract.ts";
export type ConversationMeta = ChatMeta & { titleAttempted?: boolean };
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
export function textOf(
  content:
    | string
    | readonly ({ type: "text"; text: string } | { type: string })[],
): string {
  return typeof content === "string"
    ? content
    : content
        .flatMap((p) => (p.type === "text" && "text" in p ? [p.text] : []))
        .join("\n");
}
