import {
  defineFacet,
  requireOwner,
  ownerMethods,
  ownerOnly,
  defineTable,
  json,
  arr,
  str,
  query,
  invalid,
  type Ctx,
  followNative,
  keyedRegistry,
  serveKeyed,
} from "@alex/app/v1";
import { join, BACKGROUND_CONTEXT } from "@alex/app/v1/node";
import { ServerInfo } from "@alex/app/v1/server";
import {
  Providers,
  ProviderData,
  Login,
  type ProvidersSnapshot,
} from "./contract.ts";
import { createProviderService } from "./service.ts";
import { createUsageReader } from "./usage.ts";
import { createLogins, type Logins } from "./logins.ts";
const Metas = defineTable("provider_meta", {
  version: 1,
  columns: { key: str(), value: str() },
  key: ["key"],
});
/** A narrowed provider's enabled model IDs, in catalog order; a provider without a row shows every model. */
const EnabledModels = defineTable("enabled_models", {
  version: 1,
  columns: { provider: str(), modelIds: json(arr(str()), { version: 1 }) },
  key: ["provider"],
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
          catalogPath: join(info.home.value, "model-catalog.json"),
          fetchCatalogs: info.fetchModelCatalogs.value,
        });
        await service.start();
        return service;
      },
      (s) => s.close(),
    );
    const usage = self.open(
      async () => createUsageReader(service.value),
      (reader) => reader.close(),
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
    const enabled = self.table(EnabledModels);
    const lists = self.query(enabled, query(EnabledModels), 1000);
    const catalogOf = (value: ProvidersSnapshot, provider: string) =>
      value.models.filter((m) => m.provider === provider).map((m) => m.id);
    /**
     * Forgets the lists of signed-out providers and the models a catalog dropped. A provider with a connection
     * error keeps its list: its catalog can be missing until it reconnects. A list pruned to nothing, or to the
     * whole catalog, goes back to every model.
     */
    async function prune(value: ProvidersSnapshot, ctx: Ctx) {
      const statuses = new Map(value.providers.map((p) => [p.id, p]));
      const next = (provider: string, modelIds: readonly string[]) => {
        const status = statuses.get(provider);
        if (!status?.stored) return null;
        if (status.error) return undefined;
        const catalog = catalogOf(value, provider);
        const kept = modelIds.filter((id) => catalog.includes(id));
        if (kept.length === modelIds.length) return undefined;
        return kept.length === 0 || kept.length === catalog.length
          ? null
          : kept;
      };
      if (lists.value.every((r) => next(r.provider, r.modelIds) === undefined))
        return;
      await self.tx(async (tx) => {
        for (const { provider } of lists.value) {
          const row = await tx.get(enabled, { provider });
          const change = row && next(provider, row.modelIds);
          if (change === null) await tx.delete(enabled, { provider });
          else if (change)
            await tx.put(enabled, { provider, modelIds: change });
        }
      }, ctx);
    }
    self.on(snapshot, ({ value }, ctx) => prune(value, ctx));
    return {
      statuses: self.derive([snapshot], ([value]) => value.providers),
      models: self.derive([snapshot, lists], ([value, rows]) => {
        const narrowed = new Map(
          rows.map((r) => [r.provider, new Set(r.modelIds)]),
        );
        return value.models.map((m) => ({
          ...m,
          enabled: narrowed.get(m.provider)?.has(m.id) ?? true,
        }));
      }),
      error: self.derive([snapshot], ([value]) => value.error),
      setApiKey: async ({ provider, key }) => {
        await service.value.saveApiKey(provider, key.trim());
        return null;
      },
      logout: async ({ provider }, ctx) => {
        await service.value.logout(provider);
        // Signing in again starts with every model enabled.
        await self.tx((tx) => tx.delete(enabled, { provider }), ctx);
        return null;
      },
      setEnabledModels: async ({ provider, modelIds }, ctx) => {
        service.value.provider(provider);
        const value = snapshot.value;
        const status = value.providers.find((p) => p.id === provider);
        if (!status?.stored || status.error)
          throw invalid("args", "Connect this provider to choose its models");
        // Only IDs the catalog has, in its order; a list of the whole catalog is "every model".
        const catalog = catalogOf(value, provider);
        const kept = modelIds && catalog.filter((id) => modelIds.includes(id));
        await self.tx(
          (tx) =>
            kept && kept.length < catalog.length
              ? tx.put(enabled, { provider, modelIds: kept })
              : tx.delete(enabled, { provider }),
          ctx,
        );
        return null;
      },
      refreshModels: async () => {
        const failed = await service.value.updateCatalogs({ force: true });
        const names = new Map(
          snapshot.value.providers.map((p) => [p.id, p.name]),
        );
        return { failed: failed.map((id) => names.get(id) ?? id) };
      },
      usage: (model) => usage.value.read(model),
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
        ...ownerMethods(data, [
          "setApiKey",
          "logout",
          "startLogin",
          "setEnabledModels",
          "refreshModels",
          "usage",
        ]),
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
