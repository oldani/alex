import { testApp } from "../../testing/test-app.js";
import { fauxAssistantMessage } from "@earendil-works/pi-ai/providers/faux";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { LiveDoc, type ConversationId } from "@earendil-works/pi-durable";
import { decodeId } from "../index.js";
const home = process.argv[2];
if (!home) throw new Error("Missing test home");
const { app, faux } = await testApp({ home, tokensPerSecond: 5 });
faux.setResponses([
  fauxAssistantMessage(
    "This deliberately slow answer will be cut off by a process crash.",
  ),
]);
const created = await app.conversations.create({
  requestId: "crash-request",
  projectId: null,
  model: { provider: "faux", modelId: "faux-1" },
  thinking: "medium",
  content: "Survive a crash",
});
const id = decodeId<ConversationId>(created.conversationId);
for (;;) {
  const live = await app.agent
    .get()
    .harness.snapshot(LiveDoc, id, BACKGROUND_CONTEXT);
  if (live?.generation?.message) break;
  await new Promise((resolve) => setTimeout(resolve, 10));
}
process.send?.(created);
// The parent kills this process without allowing close/abort handlers to run.
setInterval(() => {}, 1000);
