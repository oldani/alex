import { defineFacet, expectVariant, inVariant, local } from "@alex/app/v1";
import { Extensions, workerOf } from "@alex/app/v1/worker";
import { Developer } from "./contract.ts";
import { createDeveloperExtension } from "./tool.ts";

const DeveloperTools = local("alex.developer-tools", {
  version: 1,
  params: {},
  members: {},
});

export default defineFacet((host) =>
  host.serve(DeveloperTools, (_, self) => {
    const worker = workerOf(self);
    const developer = self.get(Developer, {});
    self.contribute(Extensions, {
      "alex.developer": createDeveloperExtension({
        apply: (context) =>
          worker().root(
            async (ctx) =>
              expectVariant(await ctx.get(Developer, {}), "worker").apply(
                {},
                ctx,
              ),
            context,
          ),
        checkout: () => inVariant(developer, "worker")?.checkout.value,
      }),
    });
    return {};
  }),
);
