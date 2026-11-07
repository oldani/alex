import { test } from "node:test";
import assert from "node:assert/strict";
import { fauxAssistantMessage } from "@earendil-works/pi-ai/providers/faux";
import { providerTestApp } from "../testing/provider-app.js";
test("API keys validate before save, are never returned or logged, and logout removes them", async () => {
  const fixture = await providerTestApp();
  const { app } = fixture;
  const key = "sk-test-secret-never-log";
  try {
    fixture.setStatus(401);
    const rejected = await app.inject({
      headers: { origin: "http://localhost" },
      method: "PUT",
      url: "/api/providers/fake/api-key",
      payload: { key },
    });
    assert.equal(rejected.statusCode, 422);
    assert.equal(rejected.json().error.code, "invalid_key");
    assert.equal(await app.providers.credentials.read("fake"), undefined);
    fixture.setStatus(200);
    const accepted = await app.inject({
      headers: { origin: "http://localhost" },
      method: "PUT",
      url: "/api/providers/fake/api-key",
      payload: { key: ` ${key} ` },
    });
    assert.equal(accepted.statusCode, 200);
    assert.equal(accepted.json().stored, "api_key");
    assert.deepEqual(await app.providers.credentials.read("fake"), {
      type: "api_key",
      key,
    });
    app.log.info({
      key,
      nested: { apiKey: key },
      req: { headers: { authorization: key }, body: { token: key } },
    });
    assert.ok(!accepted.body.includes(key));
    assert.ok(!rejected.body.includes(key));
    assert.ok(!fixture.logs().includes(key));
    const removed = await app.inject({
      headers: { origin: "http://localhost" },
      method: "DELETE",
      url: "/api/providers/fake/credential",
    });
    assert.equal(removed.statusCode, 204);
    assert.equal(await app.providers.credentials.read("fake"), undefined);
  } finally {
    await fixture.cleanup();
  }
});

test("SDK rejection before onResponse is invalid_key, while transport failures are unreachable", async (t) => {
  const f = await providerTestApp();
  const key = "sk-never-echo-this";
  try {
    t.mock.method(
      globalThis,
      "fetch",
      async () => new Response("Rejected", { status: 401 }),
    );
    t.mock.method(
      f.app.providers.models,
      "completeSimple",
      async (
        ...[_model, _context, options]: Parameters<
          typeof f.app.providers.models.completeSimple
        >
      ) => {
        await options?.fetch?.("https://example.test/validation");
        return fauxAssistantMessage("", {
          stopReason: "error",
          errorMessage: `401 rejected ${key}`,
        });
      },
    );
    const rejected = await f.app.inject({
      method: "PUT",
      url: "/api/providers/fake/api-key",
      headers: { origin: "http://localhost" },
      payload: { key },
    });
    assert.equal(rejected.statusCode, 422);
    assert.ok(!rejected.body.includes(key));
    t.mock.method(globalThis, "fetch", async () => {
      throw new Error(`network failed ${key}`);
    });
    const unreachable = await f.app.inject({
      method: "PUT",
      url: "/api/providers/fake/api-key",
      headers: { origin: "http://localhost" },
      payload: { key },
    });
    assert.equal(unreachable.statusCode, 502);
    assert.equal(unreachable.json().error.code, "provider_unreachable");
    assert.equal(await f.app.providers.credentials.read("fake"), undefined);
    assert.ok(!unreachable.body.includes(key));
    assert.ok(!f.logs().includes(key));
  } finally {
    await f.cleanup();
  }
});
