// Adapted from pi/apps/p2/plugins/status/worker.ts (MIT).
import {
  LiveDoc,
  type LiveState,
  type TaskGraph,
} from "@earendil-works/pi-durable";
import { defineFacet, inVariant, type Ctx } from "@alex/app/v1";
import { currentConversation, harnessOf, workerOf } from "@alex/app/v1/worker";
import { ConversationStatus, StatusReport } from "./contract.ts";
import { Conversations } from "../conversations/contract.ts";
import { Chat } from "../chat/contract.ts";
/** A busy conversation's step: its running tools first, then a compaction, the model's answer. */
function stepOf(live: LiveState | undefined, kinds: ReadonlySet<string>) {
  if (live?.tools?.some((slot) => slot.status !== "done")) return "Using tools";
  if (kinds.has("pi.compaction")) return "Compacting";
  if (kinds.has("pi.generation")) return "Thinking";
  return undefined;
}
/**
 * Follows the task graph and pushes what changed: working and its step to the status store, and the newest answer's
 * entry ID to the catalog. The worker pushes; the server never asks. Pushes run one after another.
 */
export default defineFacet((host) => {
  const viewers = host.references(Chat);
  host.serve(StatusReport, (_, self) => {
    const harness = harnessOf(self),
      worker = workerOf(self);
    const target = self.get(ConversationStatus, {}),
      catalog = self.get(Conversations, {});
    const graph = self.follow((observer, ctx) =>
      harness().durable.observeTaskGraph(observer, ctx),
    );
    let last: Promise<unknown> = Promise.resolve();
    let sent: string | undefined;
    let answered: number | undefined;
    async function report(ctx: Ctx) {
      const durable = harness().durable;
      const kinds = new Set(
        Object.values((graph.value as TaskGraph).tasks)
          .filter((task) => !task.background)
          .map((task) => task.kind),
      );
      // Only the current branch runs: switching is refused while it does.
      const current = await currentConversation(durable, ctx);
      const live = await durable.snapshot(LiveDoc, current, ctx);
      const working = kinds.size > 0 || !!live?.run;
      const step = working ? stepOf(live, kinds) : undefined;
      const work = { working, ...(step ? { step } : {}) };
      const key = JSON.stringify(work);
      const status = inVariant(target, "worker");
      if (status && key !== sent) {
        await status.report(work, ctx);
        sent = key;
      }
      if (working) return;
      // A settled run: report its answer once.
      const page = await (await durable.conversation(current, ctx))?.entries(
        { order: "descending" },
        20,
        undefined,
        ctx,
      );
      const answer = page?.items.find((entry) =>
        entry.model?.some((message) => message.role === "assistant"),
      )?.id;
      const reports = inVariant(catalog, "worker");
      if (answer !== undefined && answer !== answered && reports) {
        await reports.report(
          { updatedAt: Date.now(), lastAnswer: answer },
          ctx,
        );
        answered = answer;
      }
    }
    const push = (ctx: Ctx) => {
      const run = last.then(() => report(ctx));
      last = run.catch(() => {});
      return run;
    };
    self.on(graph, async (_, ctx) => push(ctx));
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
