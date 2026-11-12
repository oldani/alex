import {
  ROOT_CONVERSATION_ID,
  type LiveState,
  type UsageState,
} from "@earendil-works/pi-durable";
import { defineFacet, local, inVariant } from "@alex/app/v1";
import { harnessOf, workerOf } from "@alex/app/v1/worker";
import { ConversationStatus } from "./contract.ts";
import { Conversations } from "../conversations/contract.ts";
import { Chat } from "../chat/contract.ts";
const Status = local("alex.worker-status", {
  version: 1,
  params: {},
  members: {},
});
export default defineFacet((host) => {
  const viewers = host.references(Chat);
  host.serve(Status, (_, self) => {
    const harness = harnessOf(self),
      worker = workerOf(self);
    const target = self.get(ConversationStatus, {}),
      catalog = self.get(Conversations, {});
    const view = self.follow((observer, ctx) =>
      harness().durable.observeConversation(
        ROOT_CONVERSATION_ID,
        observer,
        ctx,
      ),
    );
    self.on(view, async ({ value }, ctx) => {
      const live = value.docs["pi.live"] as LiveState | undefined;
      const status = inVariant(target, "worker");
      if (status)
        await status.report(
          {
            conversation: worker().init.conversation,
            generation: worker().init.generation,
            working: !!live?.run,
            ...(live?.generation
              ? { step: "Thinking" }
              : live?.tools?.length
                ? { step: "Using tools" }
                : {}),
          },
          ctx,
        );
      const last = value.entries
        .filter((entry) => entry.model?.some((m) => m.role === "assistant"))
        .at(-1);
      const report = inVariant(catalog, "worker");
      if (last && report)
        await report.report(
          {
            id: worker().init.conversation,
            generation: worker().init.generation,
            updatedAt: Date.now(),
            lastAnswer: last.id,
          },
          ctx,
        );
    });
    self.on(viewers, ({ value }) => {
      worker().liveness.set("viewers", value.length);
    });
    return {};
  });
});
