import {
  ROOT_CONVERSATION_ID,
  type LiveState,
  type UsageState,
} from "@earendil-works/pi-durable";
import { defineFacet, inVariant, type Ctx } from "@alex/app/v1";
import { harnessOf, workerOf } from "@alex/app/v1/worker";
import { ConversationStatus, StatusReport } from "./contract.ts";
import { Conversations } from "../conversations/contract.ts";
import { Chat } from "../chat/contract.ts";
export default defineFacet((host) => {
  const viewers = host.references(Chat);
  host.serve(StatusReport, (_, self) => {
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
    async function push(ctx: Ctx) {
      const value = view.value,
        live = value.docs["pi.live"] as LiveState | undefined,
        usage = value.docs["pi.usage"] as UsageState | undefined;
      const status = inVariant(target, "worker");
      if (status)
        await status.report(
          {
            conversation: worker().init.conversation,
            generation: worker().init.generation,
            working: !!live?.run,
            usage: {
              tokens: Object.values(usage?.models ?? {}).reduce(
                (n, u) => n + u.totalTokens,
                0,
              ),
              cost: Object.values(usage?.models ?? {}).reduce(
                (n, u) => n + u.cost.total,
                0,
              ),
            },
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
          .at(-1),
        report = inVariant(catalog, "worker");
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
    }
    self.on(view, async (_, ctx) => push(ctx));
    self.on(viewers, ({ value }) =>
      worker().liveness.set("viewers", value.length),
    );
    return {
      push: async (_, ctx) => {
        await push(ctx);
        return null;
      },
    };
  });
});
