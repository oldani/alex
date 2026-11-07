import { test } from "node:test";
import assert from "node:assert/strict";
import { providerTestApp } from "../testing/provider-app.js";
const headers = { origin: "http://localhost" };
test("API keys validate before save, are never returned or logged, and logout removes them", async (t) => {
  const fixture = await providerTestApp();
  const { app } = fixture;
  const key = "sk-test-secret-never-log";
  const save = (value: string) =>
    app.inject({
      headers,
      method: "PUT",
      url: "/api/providers/fake/api-key",
      payload: { key: value },
    });
  try {
    const fetch = t.mock.method(
      globalThis,
      "fetch",
      async () => new Response(`Rejected ${key}`, { status: 401 }),
    );
    const rejected = await save(key);
    assert.equal(rejected.statusCode, 422);
    assert.equal(rejected.json().error.code, "invalid_key");
    assert.equal(await app.providers.credentials.read("fake"), undefined);
    fetch.mock.mockImplementation(async () => {
      throw new Error(`network failed ${key}`);
    });
    const unreachable = await save(key);
    assert.equal(unreachable.statusCode, 502);
    assert.equal(unreachable.json().error.code, "provider_unreachable");
    assert.equal(await app.providers.credentials.read("fake"), undefined);
    fetch.mock.mockImplementation(async () => new Response("{}"));
    const accepted = await save(` ${key} `);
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
    for (const response of [accepted, rejected, unreachable])
      assert.ok(!response.body.includes(key));
    assert.ok(!fixture.logs().includes(key));
    const removed = await app.inject({
      headers,
      method: "DELETE",
      url: "/api/providers/fake/credential",
    });
    assert.equal(removed.statusCode, 204);
    assert.equal(await app.providers.credentials.read("fake"), undefined);
    const unknown = await app.inject({
      headers,
      method: "DELETE",
      url: "/api/providers/missing/credential",
    });
    assert.equal(unknown.statusCode, 404);
  } finally {
    await fixture.cleanup();
  }
});
