import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { createProvider } from "@earendil-works/pi-ai/models";
import { envApiKeyAuth } from "@earendil-works/pi-ai";
import { fauxProvider } from "@earendil-works/pi-ai/providers/faux";
import { FileCredentials } from "#src/app/v1/node/credentials.ts";
import { temporaryHome } from "#support/chord.ts";
import {
  createProviderService,
  modelInfo,
} from "#plugins/providers/service.ts";

test("environment keys are ignored, saved keys connect, and failed OAuth refresh reports an error", async (t) => {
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
    catalogPath: join(temp.home, "model-catalog.json"),
    providers: [provider],
  });
  t.after(async () => {
    await service.close();
    await temp.close();
  });
  process.env.FAKE_KEY = "env-secret";
  t.after(() => {
    delete process.env.FAKE_KEY;
  });
  await service.refresh();
  assert.deepEqual(await service.available(), []);
  await service.saveApiKey("fake", "stored-secret");
  assert.equal(service.snapshot.providers[0]?.stored, "api_key");
  assert.deepEqual(
    service.snapshot.models,
    provider
      .getModels()
      .map((m) => modelInfo(m, "Fake"))
      .sort((a, b) => a.name.localeCompare(b.name)),
  );
  provider.auth.oauth = {
    name: "Fake OAuth",
    login: async () => ({
      type: "oauth",
      access: "expired",
      refresh: "refresh",
      expires: 0,
    }),
    refresh: async () => {
      throw new Error("private-refresh-error");
    },
    toAuth: async (current) => ({ apiKey: current.access }),
  };
  await service.credentials.modify("fake", async () => ({
    type: "oauth",
    access: "expired",
    refresh: "refresh",
    expires: 0,
  }));
  await assert.rejects(service.models.getAuth("fake"));
  await service.refresh();
  assert.equal(service.snapshot.providers[0]?.error?.code, "oauth");
  assert.equal(service.snapshot.providers[0]?.stored, "oauth");
  assert.ok(!JSON.stringify(service.snapshot).includes("secret"));
  assert.ok(!JSON.stringify(service.snapshot).includes("private"));
  // A metadata-only check must not hide the failure for the same tokens.
  await service.refresh();
  assert.equal(service.snapshot.providers[0]?.error?.code, "oauth");

  provider.auth.oauth.refresh = async () => ({
    type: "oauth",
    access: "recovered-secret",
    refresh: "rotated-secret",
    expires: Date.now() + 3_600_000,
  });
  await service.models.getAuth("fake");
  await service.refresh();
  assert.equal(service.snapshot.providers[0]?.error, undefined);
  assert.ok(service.snapshot.models.length > 0);

  // Another process can recover the shared credentials, too.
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
  const failedAgain = await service.refresh();
  assert.equal(failedAgain.providers[0]?.error?.code, "oauth");
  const workerCredentials = new FileCredentials(join(temp.home, "auth.json"));
  try {
    await workerCredentials.modify("fake", async () => ({
      type: "oauth",
      access: "worker-secret",
      refresh: "worker-refresh",
      expires: Date.now() + 3_600_000,
    }));
    await service.refresh();
    assert.equal(service.snapshot.providers[0]?.error, undefined);
    assert.ok(!JSON.stringify(service.snapshot).includes("secret"));
  } finally {
    await workerCredentials.close();
  }
  await service.logout("fake");
  assert.equal(service.snapshot.providers[0]?.stored, undefined);
  assert.equal(service.snapshot.providers[0]?.error, undefined);
});
