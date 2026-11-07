import { test } from "node:test";
import assert from "node:assert/strict";
import { providerTestApp } from "../testing/provider-app.js";
test("settings expose only user settings, validate catalog models, and invalidate available cache", async () => {
  const f = await providerTestApp();
  const { app } = f;
  try {
    assert.deepEqual((await app.inject("/api/settings")).json(), {
      defaultModel: null,
      defaultThinking: "medium",
    });
    assert.deepEqual((await app.inject("/api/models")).json(), []);
    const model = f.provider.getModels()[0];
    assert.ok(model);
    const headers = { origin: "http://localhost" };
    const invalid = await app.inject({
      method: "PATCH",
      url: "/api/settings",
      headers,
      payload: { defaultModel: { provider: "fake", modelId: "missing" } },
    });
    assert.equal(invalid.statusCode, 422);
    const saved = await app.inject({
      method: "PATCH",
      url: "/api/settings",
      headers,
      payload: {
        defaultModel: { provider: "fake", modelId: model.id },
        defaultThinking: "high",
      },
    });
    assert.equal(saved.statusCode, 200);
    assert.equal(saved.json().defaultThinking, "high");
    await app.providers.credentials.modify("fake", async () => ({
      type: "api_key",
      key: "secret",
    }));
    assert.ok((await app.inject("/api/models")).json().length > 0);
    await app.providers.models.logout("fake");
    assert.deepEqual((await app.inject("/api/models")).json(), []);
    const bad = await app.inject({
      method: "PATCH",
      url: "/api/settings",
      headers,
      payload: { device_id: "bad" },
    });
    assert.equal(bad.statusCode, 400);
  } finally {
    await f.cleanup();
  }
});
