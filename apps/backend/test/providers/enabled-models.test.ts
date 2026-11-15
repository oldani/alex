import assert from "node:assert/strict";
import test from "node:test";
import { fauxProvider } from "@earendil-works/pi-ai/providers/faux";
import { createProvider } from "@earendil-works/pi-ai/models";
import { withAbortSignal } from "@earendil-works/chord/context";
import { until } from "@alex/app/v1";
import { SERVER_PACKAGES } from "#src/hosts/host-packages.ts";
import { pluginFixture, clientOf, ctx } from "#support/chord.ts";
import { Providers, type ModelInfo } from "#plugins/providers/contract.ts";

test("enabled models: every model at sign-in, narrowing, pruning, and sign-out", async (t) => {
  const faux = fauxProvider({
    provider: "anthropic",
    models: [{ id: "a" }, { id: "b" }, { id: "c" }],
  });
  // The catalog the provider reports; the test removes models from it.
  let catalog = faux.provider.getModels();
  // The registry keeps only offered IDs, so the fixture stands in for Anthropic.
  const base = createProvider({
    id: "anthropic",
    name: "Anthropic",
    models: catalog,
    api: {
      stream: faux.provider.stream,
      streamSimple: faux.provider.streamSimple,
    },
    auth: {
      apiKey: {
        name: "Fixture key",
        login: async () => ({ type: "api_key", key: "fixture" }),
        resolve: async ({ credential }) =>
          credential?.key
            ? { auth: { apiKey: credential.key }, source: "stored credential" }
            : undefined,
      },
    },
  });
  const provider = Object.assign(Object.create(base), {
    getModels: () => catalog,
    getAllModels: () => catalog,
  });
  const modules = {
    ...SERVER_PACKAGES,
    "@earendil-works/pi-ai/providers/all": {
      ...SERVER_PACKAGES["@earendil-works/pi-ai/providers/all"],
      builtinProviders: () => [provider],
    },
  };
  const f = await pluginFixture("providers", { modules });
  t.after(() => f.cleanup());
  const a = await clientOf(f.host);
  t.after(() => a.client.close(ctx));
  const providers = await a.client.get(Providers, {}, ctx);
  const enabled = (models: readonly ModelInfo[]) =>
    models.map((m) => `${m.id}:${m.enabled}`).join(" ");
  const settle = (expected: string) =>
    until(
      providers.models,
      (models) => enabled(models) === expected,
      withAbortSignal(AbortSignal.timeout(4000), ctx),
    );

  await assert.rejects(
    providers.setEnabledModels({ provider: "anthropic", modelIds: ["a"] }, ctx),
    /Connect this provider/,
  );
  await providers.setApiKey({ provider: "anthropic", key: "key" }, ctx);
  assert.equal(enabled(providers.models.value), "a:true b:true c:true");

  // Unknown IDs are dropped; a list of the whole catalog means every model.
  await providers.setEnabledModels(
    { provider: "anthropic", modelIds: ["c", "a", "gone"] },
    ctx,
  );
  await settle("a:true b:false c:true");
  await providers.setEnabledModels(
    { provider: "anthropic", modelIds: ["a", "b", "c"] },
    ctx,
  );
  await settle("a:true b:true c:true");
  catalog = [
    ...catalog,
    ...fauxProvider({ provider: "anthropic", models: [{ id: "d" }] }).models,
  ];
  await providers.setApiKey({ provider: "anthropic", key: "key" }, ctx);
  await settle("a:true b:true c:true d:true");

  // A model that leaves the catalog leaves the list; pruning it to nothing enables every model.
  await providers.setEnabledModels(
    { provider: "anthropic", modelIds: ["a", "b"] },
    ctx,
  );
  await settle("a:true b:true c:false d:false");
  catalog = catalog.filter((m) => m.id !== "b");
  await providers.setApiKey({ provider: "anthropic", key: "key" }, ctx);
  await settle("a:true c:false d:false");
  catalog = catalog.filter((m) => m.id !== "a");
  await providers.setApiKey({ provider: "anthropic", key: "key" }, ctx);
  await settle("c:true d:true");

  // An empty list stays empty; signing out forgets it.
  await providers.setEnabledModels(
    { provider: "anthropic", modelIds: [] },
    ctx,
  );
  await settle("c:false d:false");
  await providers.logout({ provider: "anthropic" }, ctx);
  await providers.setApiKey({ provider: "anthropic", key: "key" }, ctx);
  await settle("c:true d:true");
  assert.deepEqual(f.unserved(), []);
  assert.deepEqual(f.errors, []);
});
