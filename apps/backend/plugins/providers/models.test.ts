import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { createProvider } from "@earendil-works/pi-ai/models";
import { envApiKeyAuth } from "@earendil-works/pi-ai";
import { fauxProvider } from "@earendil-works/pi-ai/providers/faux";
import { temporaryHome } from "../../src/testing/chord.ts";
import { createProviderService, modelInfo } from "./service.ts";

test("model metadata, stored precedence and failed OAuth refresh never fall back to an environment key", async (t) => {
  const temp = await temporaryHome();
  const faux = fauxProvider();
  const provider = createProvider({
    id: "fake",
    name: "Fake",
    models: faux.provider.getModels().map((m) => ({ ...m, provider: "fake" })),
    api: {
      stream: faux.provider.stream,
      streamSimple: faux.provider.streamSimple,
    },
    auth: { apiKey: envApiKeyAuth("Fake key", ["FAKE_KEY"]) },
  });
  const service = createProviderService({
    path: join(temp.home, "auth.json"),
    providers: [provider],
    authContext: {
      env: async () => "env-secret",
      fileExists: async () => false,
    },
  });
  t.after(async () => {
    await service.close();
    await temp.close();
  });
  await service.refresh();
  assert.equal((await service.status("fake")).active?.source, "FAKE_KEY");
  await service.credentials.modify("fake", async () => ({
    type: "api_key",
    key: "stored-secret",
  }));
  await service.refresh();
  assert.equal(service.snapshot.providers[0]?.stored, "api_key");
  assert.equal(
    service.snapshot.providers[0]?.active?.source,
    "stored credential",
  );
  assert.deepEqual(
    await service.available(),
    provider
      .getModels()
      .map(modelInfo)
      .sort((a, b) => a.name.localeCompare(b.name)),
  );
  let refreshes = 0;
  provider.auth.oauth = {
    name: "Fake OAuth",
    login: async () => ({
      type: "oauth",
      access: "expired",
      refresh: "refresh",
      expires: 0,
    }),
    refresh: async (current) => {
      refreshes++;
      return { ...current, access: "refreshed", expires: Date.now() + 3600000 };
    },
    toAuth: async (current) => ({ apiKey: current.access }),
  };
  await service.credentials.modify("fake", async () => ({
    type: "oauth",
    access: "expired",
    refresh: "refresh",
    expires: 0,
  }));
  const results = await Promise.all([
    service.models.getAuth("fake"),
    service.models.getAuth("fake"),
  ]);
  assert.equal(refreshes, 1);
  assert.ok(results.every((r) => r?.auth.apiKey === "refreshed"));
  await service.credentials.modify("fake", async () => ({
    type: "oauth",
    access: "expired",
    refresh: "refresh",
    expires: 0,
  }));
  provider.auth.oauth.refresh = async () => {
    throw new Error("private-refresh-error");
  };
  await assert.rejects(service.models.getAuth("fake"));
  await service.refresh();
  assert.equal(service.snapshot.providers[0]?.error?.code, "oauth");
  assert.equal(service.snapshot.providers[0]?.active?.type, "oauth");
  assert.ok(!JSON.stringify(service.snapshot).includes("secret"));
  assert.ok(!JSON.stringify(service.snapshot).includes("private"));
  await service.logout("fake");
  assert.equal(service.snapshot.providers[0]?.stored, undefined);
  assert.equal(service.snapshot.providers[0]?.error, undefined);
});
