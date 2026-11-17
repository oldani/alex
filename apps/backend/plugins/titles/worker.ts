import { defineFacet, local, inVariant } from "@alex/app/v1";
import {
  Extensions,
  harnessOf,
  workerOf,
  conversationMeta,
} from "@alex/app/v1/worker";
import { Conversations } from "../conversations/contract.ts";
import { createAlexTitles } from "./titles.ts";
const Titles = local("alex.titles", { version: 1, params: {}, members: {} });
export default defineFacet((host) =>
  host.serve(Titles, (_, self) => {
    const harness = harnessOf(self),
      worker = workerOf(self),
      reports = self.get(Conversations, {});
    self.contribute(Extensions, {
      "alex.titles": createAlexTitles(async (context) => {
        const doc = await conversationMeta(harness().durable, context);
        if (!doc) return;
        await worker().root(async (ctx) => {
          const target = inVariant(reports, "worker");
          if (!target) throw new Error("Catalog unavailable");
          await target.report(
            { title: doc.title, titleSource: doc.titleSource },
            ctx,
          );
        }, context);
      }),
    });
    return {};
  }),
);
