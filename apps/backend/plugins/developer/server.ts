import {
  defineFacet,
  followNative,
  forbidden,
  grantBy,
  notGranted,
  isOwner,
  requireOwner,
} from "@alex/app/v1";
import { Updates } from "@alex/app/v1/server";
import { Developer } from "./contract.ts";

export default defineFacet((host) => {
  host.serve(
    Developer,
    (_, principal, _admitted, self) => {
      const registry = self.registry(Updates);
      const updates = () => {
        const value = registry.value.get("default");
        if (!value) throw new Error("Updates unavailable");
        return value;
      };
      if (principal.kind === "worker")
        return {
          webBuild: notGranted,
          apply: async (_, ctx) => {
            if (ctx.principal?.kind !== "worker")
              throw forbidden("Worker required");
            return updates().apply(ctx);
          },
        };
      requireOwner(principal);
      const webBuild = followNative(
        self,
        (changed) => updates().subscribe(changed),
        () => updates().webBuild(),
      );
      return { webBuild: () => webBuild, apply: notGranted };
    },
    {
      admit: grantBy((p) =>
        isOwner(p) ? ["owner"] : p.kind === "worker" ? ["worker"] : [],
      ),
    },
  );
});
