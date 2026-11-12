import {
  defineFacet,
  requireOwner,
  defineTable,
  str,
  forbidden,
  isOwner,
  followNative,
  PluginError,
  defineRegistry,
} from "@alex/app/v1";
import { join, BACKGROUND_CONTEXT } from "@alex/app/v1/node";
import { ServerInfo } from "@alex/app/v1/server";
import { Providers, ProviderData, Login } from "./contract.ts";
import { createProviderService } from "./service.ts";
import { createLogins } from "./logins.ts";
const Metas = defineTable("provider_meta", {
  version: 1,
  columns: { key: str(), value: str() },
  key: ["key"],
});
export const ProviderNatives = defineRegistry<
  () => ReturnType<typeof createLogins>,
  (() => ReturnType<typeof createLogins>) | undefined
>("alex.provider-natives", { version: 1 });
export default defineFacet((host) => {
  host.serve(ProviderNatives, { compose: (entries) => entries[0]?.value });
  host.serve(ProviderData, (_, self) => {
    const info = self.get(ServerInfo, {});
    const meta = self.table(Metas);
    const service = self.open(
      async () => {
        const service = createProviderService({
          path: join(info.home.value, "auth.json"),
        });
        await service.refresh();
        return service;
      },
      (s) => s.close(),
    );
    const logins = self.open(
      async () =>
        createLogins(service.value, {
          getMeta: async (key) =>
            (await meta.get({ key }, BACKGROUND_CONTEXT))?.value,
          setMeta: async (key, value) => {
            await self.tx(
              (tx) => tx.put(meta, { key, value }),
              BACKGROUND_CONTEXT,
            );
          },
        }),
      (l) => l.close(),
    );
    self.contribute(ProviderNatives, () => logins.value);
    const snapshot = followNative(
      self,
      (changed) => service.value.subscribe(() => changed()),
      () => ({ ...service.value.snapshot, error: service.value.error }),
    );
    return {
      statuses: self.derive([snapshot], ([value]) => value.providers),
      models: self.derive([snapshot], ([value]) => value.models),
      error: self.derive([snapshot], ([value]) => value.error),
      setApiKey: async ({ provider, key }) => {
        const result = await service.value.saveApiKey(provider, key.trim());
        if (result !== "saved")
          throw new PluginError(
            result === "invalid" ? "invalid_key" : "provider_unreachable",
            result === "invalid"
              ? "Invalid API key"
              : "Provider is unreachable",
          );
        return null;
      },
      logout: async ({ provider }) => {
        await service.value.logout(provider);
        return null;
      },
      startLogin: async ({ provider }) => ({
        id: await logins.value.start(provider),
      }),
    };
  });
  host.serve(Providers, (_, principal, self) => {
    if (!isOwner(principal)) throw forbidden("Owner required");
    const data = self.get(ProviderData, {});
    return {
      variant: "owner",
      members: {
        statuses: data.statuses,
        models: data.models,
        error: data.error,
        setApiKey: (args, ctx) => {
          requireOwner(ctx.principal);
          return data.setApiKey(args, ctx);
        },
        logout: (args, ctx) => {
          requireOwner(ctx.principal);
          return data.logout(args, ctx);
        },
        startLogin: (args, ctx) => {
          requireOwner(ctx.principal);
          return data.startLogin(args, ctx);
        },
      },
    };
  });
  host.serve(Login, ({ id }, principal, self) => {
    if (!isOwner(principal)) throw forbidden("Owner required");
    self.get(ProviderData, {});
    const registry = self.registry(ProviderNatives);
    const flows = () => {
      const value = registry.value;
      if (!value) throw new Error("Login service unavailable");
      return value();
    };
    return {
      variant: "owner",
      members: {
        value: followNative(
          self,
          (changed) => flows().subscribe(id, () => changed()),
          () => flows().state(id),
        ),
        answer: async ({ step, value }, ctx) => {
          requireOwner(ctx.principal);
          flows().answer(id, step, value);
          return null;
        },
        cancel: async (ctx) => {
          requireOwner(ctx.principal);
          flows().cancel(id);
          return null;
        },
      },
    };
  });
});
