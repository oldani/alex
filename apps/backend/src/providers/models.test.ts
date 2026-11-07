import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProvider, createModels } from "@earendil-works/pi-ai/models";
import { envApiKeyAuth } from "@earendil-works/pi-ai";
import { fauxProvider } from "@earendil-works/pi-ai/providers/faux";
import { openAlexDb } from "../db/alex-db.js";
import { SqliteCredentialStore } from "./credential-store.js";
import { createProviderService, modelInfo } from "./models.js";

test("provider metadata and model availability follow stored credentials over environment", async () => {
  const home = await mkdtemp(join(tmpdir(), "alex-models-"));
  const db = await openAlexDb(home);
  try {
    const credentials = new SqliteCredentialStore(db);
    const models = createModels({
      credentials,
      authContext: {
        env: async () => "env-secret",
        fileExists: async () => false,
      },
    });
    const faux = fauxProvider();
    const provider = createProvider({
      id: "fake",
      name: "Fake",
      models: faux.provider
        .getModels()
        .map((m) => ({ ...m, provider: "fake" })),
      api: {
        stream: faux.provider.stream,
        streamSimple: faux.provider.streamSimple,
      },
      auth: { apiKey: envApiKeyAuth("Fake key", ["FAKE_KEY"]) },
    });
    models.setProvider(provider);
    const service = createProviderService(models, credentials);
    assert.equal((await service.status("fake")).active?.source, "FAKE_KEY");
    await credentials.modify("fake", async () => ({
      type: "api_key",
      key: "stored-secret",
    }));
    const status = await service.status("fake");
    assert.equal(status.stored, "api_key");
    assert.equal(status.active?.source, "stored credential");
    assert.ok(!JSON.stringify(status).includes("secret"));
    assert.deepEqual(
      await service.available(),
      provider
        .getModels()
        .map(modelInfo)
        .sort((a, b) => a.name.localeCompare(b.name)),
    );
    let refreshes = 0;
    provider.auth.oauth = {
      name: "Fake subscription",
      login: async () => ({
        type: "oauth",
        access: "initial",
        refresh: "refresh",
        expires: 0,
      }),
      refresh: async (current) => {
        refreshes++;
        return {
          ...current,
          access: "refreshed",
          expires: Date.now() + 3600_000,
        };
      },
      toAuth: async (current) => ({ apiKey: current.access }),
    };
    await credentials.modify("fake", async () => ({
      type: "oauth",
      access: "expired",
      refresh: "refresh",
      expires: 0,
    }));
    const auth = await Promise.all([
      models.getAuth("fake"),
      models.getAuth("fake"),
    ]);
    assert.equal(refreshes, 1);
    assert.ok(auth.every((result) => result?.auth.apiKey === "refreshed"));
    assert.equal((await credentials.read("fake"))?.type, "oauth");
    await credentials.modify("fake", async () => ({
      type: "oauth",
      access: "expired",
      refresh: "refresh",
      expires: 0,
    }));
    provider.auth.oauth.refresh = async () => {
      throw new Error("refresh-secret");
    };
    await assert.rejects(models.getAuth("fake"));
    assert.equal((await service.status("fake")).error?.code, "oauth");
    // Failed OAuth must not fall back to FAKE_KEY from the environment.
    assert.equal((await service.status("fake")).active?.type, "oauth");
    await models.logout("fake");
    assert.equal((await service.status("fake")).stored, undefined);
    service.close();
  } finally {
    await db.close();
    await rm(home, { recursive: true, force: true });
  }
});
