import { defineFacet, followNative, requireOwner } from "@alex/app/v1";
import { Updates } from "@alex/app/v1/server";
import { Developer } from "./contract.ts";

export default defineFacet((host) => {
  host.serve(Developer, (_, principal, self) => {
    requireOwner(principal);
    const registry = self.registry(Updates);
    const updates = () => {
      const value = registry.value.get("default");
      if (!value) throw new Error("Updates unavailable");
      return value;
    };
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
