import {
  defineFacet,
  isOwner,
  forbidden,
  followNative,
  constant,
  type Ctx,
} from "@alex/app/v1";
import { OwnerAccesses, ServerInfo } from "@alex/app/v1/server";
import { Devices } from "./contract.ts";
export default defineFacet((host) => {
  host.serve(Devices, ({ device, origin }, principal, self) => {
    if (!isOwner(principal) || principal.device !== device)
      throw forbidden("Owner required");
    const info = self.get(ServerInfo, {});
    const registry = self.registry(OwnerAccesses);
    const access = () => {
      const value = registry.value.get("owner");
      if (!value) throw new Error("Owner access unavailable");
      return value;
    };
    const devices = followNative(
      self,
      (changed) => access().access.subscribe(changed),
      () => access().access.list(),
    );
    const owner = (ctx: Ctx) => {
      if (!ctx.principal || !isOwner(ctx.principal))
        throw forbidden("Owner required");
    };
    return {
      variant: "owner",
      members: {
        devices,
        current: constant(device),
        localOnly: self.derive([info.publicUrl], ([url]) => !url),
        addLink: async (ctx) => {
          owner(ctx);
          const base = new URL(info.publicUrl.value ?? origin);
          if (
            !["http:", "https:"].includes(base.protocol) ||
            base.username ||
            base.password ||
            base.pathname !== "/" ||
            base.search ||
            base.hash ||
            (base.protocol === "http:" &&
              !["localhost", "127.0.0.1", "[::1]"].includes(base.hostname))
          )
            throw forbidden("Invalid device link origin");
          return {
            url: `${base.origin}/owner#${access().access.issueToken()}`,
            expires: Date.now() + 600000,
          };
        },
        rename: async ({ id, label }, ctx) => {
          owner(ctx);
          await access().access.rename(id, label.trim());
          return null;
        },
        signOut: async ({ id }, ctx) => {
          owner(ctx);
          await access().access.signOut(id);
          access().revoke({ device: id }, ctx);
          return null;
        },
        signOutAll: async (ctx) => {
          owner(ctx);
          await access().access.signOutAll();
          access().revoke({ owners: true }, ctx);
          return null;
        },
      },
    };
  });
});
