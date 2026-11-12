import {
  defineFacet,
  requireOwner,
  ownerMethods,
  ownerOnly,
  defineTable,
  str,
  followNative,
  domainError,
  keyedRegistry,
  serveKeyed,
} from "@alex/app/v1";
import { join, BACKGROUND_CONTEXT } from "@alex/app/v1/node";
import { ServerInfo } from "@alex/app/v1/server";
import { Providers, ProviderData, Login } from "./contract.ts";
import { createProviderService } from "./service.ts";
import { createLogins, type Logins } from "./logins.ts";
const Metas = defineTable("provider_meta", {
  version: 1,
  columns: { key: str(), value: str() },
  key: ["key"],
});
/** The login flows of `ProviderData`, read at each use (`default`). */
const LoginFlows = keyedRegistry<() => Logins>("alex.login-flows");
export default defineFacet((host) => {
  serveKeyed(host, LoginFlows);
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
    self.contribute(LoginFlows, { default: () => logins.value });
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
          throw domainError(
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
    requireOwner(principal);
    const data = self.get(ProviderData, {});
    return {
      variant: "owner",
      members: {
        statuses: data.statuses,
        models: data.models,
        error: data.error,
        ...ownerMethods(data, ["setApiKey", "logout", "startLogin"]),
      },
    };
  });
  host.serve(Login, ({ id }, principal, self) => {
    requireOwner(principal);
    // Holding the data object keeps its login flows open while this login is viewed.
    self.get(ProviderData, {});
    const registry = self.registry(LoginFlows);
    const flows = () => {
      const value = registry.value.get("default");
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
        answer: ownerOnly(async ({ step, value }) => {
          flows().answer(id, step, value);
          return null;
        }),
        cancel: ownerOnly(async () => {
          flows().cancel(id);
          return null;
        }),
      },
    };
  });
});
