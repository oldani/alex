import {
  defineFacet,
  followNative,
  forbidden,
  requireOwner,
} from "@alex/app/v1";
import { Updates } from "@alex/app/v1/server";
import { Developer } from "./contract.ts";

export default defineFacet((host) => {
  host.serve(Developer, (_, principal, self) => {
    const registry = self.registry(Updates);
    const updates = () => {
      const value = registry.value.get("default");
      if (!value) throw new Error("Updates unavailable");
      return value;
    };
    if (principal.kind === "worker")
      return {
        variant: "worker",
        members: {
          checkout: followNative(
            self,
            () => () => {},
            () => updates().checkout,
          ),
          apply: async (_, ctx) => {
            if (ctx.principal?.kind !== "worker")
              throw forbidden("Worker required");
            return updates().apply(ctx);
          },
        },
      };
    requireOwner(principal);
    return {
      variant: "owner",
      members: {
        webBuild: followNative(
          self,
          (changed) => updates().subscribe(changed),
          () => updates().webBuild(),
        ),
      },
    };
  });
});
