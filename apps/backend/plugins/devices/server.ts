import {
  defineFacet,
  requireOwner,
  ownerOnly,
  forbidden,
  followNative,
  constant,
} from "@alex/app/v1";
import { OwnerAccesses, ServerInfo, linkOrigin } from "@alex/app/v1/server";
import { Devices } from "./contract.ts";
export default defineFacet((host) => {
  host.serve(Devices, (_, principal, self) => {
    const { device } = requireOwner(principal);
    const info = self.get(ServerInfo, {});
    const registry = self.registry(OwnerAccesses);
    const owner = () => {
      const value = registry.value.get("owner");
      if (!value) throw new Error("Owner access unavailable");
      return value;
    };
    return {
      variant: "owner",
      members: {
        devices: followNative(
          self,
          (changed) => owner().access.subscribe(changed),
          () => owner().access.list(),
        ),
        current: constant(device),
        localOnly: self.derive([info.publicUrl], ([url]) => !url),
        addLink: ownerOnly(async ({ origin }) => {
          const base = linkOrigin(info.publicUrl.value ?? origin);
          if (!base) throw forbidden("Invalid device link origin");
          const { token, expires } = owner().access.issueToken();
          return { url: `${base}/owner#${token}`, expires };
        }),
        rename: ownerOnly(async ({ id, label }) => {
          await owner().access.rename(id, label.trim());
          return null;
        }),
        signOut: ownerOnly(async ({ id }, ctx) => {
          await owner().access.signOut(id);
          owner().revoke({ device: id }, ctx);
          return null;
        }),
        signOutAll: ownerOnly(async (ctx) => {
          await owner().access.signOutAll();
          owner().revoke({ owners: true }, ctx);
          return null;
        }),
      },
    };
  });
});
