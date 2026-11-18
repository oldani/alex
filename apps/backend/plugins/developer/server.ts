import { defineFacet, forbidden } from "@alex/app/v1";
import { Updates } from "@alex/app/v1/server";
import { Developer } from "./contract.ts";

export default defineFacet((host) => {
  host.serve(Developer, (_, principal, self) => {
    if (principal.kind !== "worker") throw forbidden("Worker required");
    const registry = self.registry(Updates);
    return {
      variant: "worker",
      members: {
        apply: async (_, ctx) => {
          if (ctx.principal?.kind !== "worker")
            throw forbidden("Worker required");
          const updates = registry.value.get("default");
          if (!updates) throw new Error("Updates unavailable");
          return updates.apply(ctx);
        },
      },
    };
  });
});
