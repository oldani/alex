import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Writable } from "node:stream";
import { createProvider } from "@earendil-works/pi-ai/models";
import { envApiKeyAuth } from "@earendil-works/pi-ai";
import {
  fauxProvider,
  fauxAssistantMessage,
} from "@earendil-works/pi-ai/providers/faux";
import { createApp } from "../app.js";

export async function providerTestApp() {
  const home = await mkdtemp(join(tmpdir(), "alex-providers-"));
  const faux = fauxProvider();
  faux.setResponses([fauxAssistantMessage("ok"), fauxAssistantMessage("ok")]);
  let httpStatus = 200;
  const provider = createProvider({
    id: "fake",
    name: "Fake",
    models: faux.provider.getModels().map((m) => ({ ...m, provider: "fake" })),
    auth: { apiKey: envApiKeyAuth("Fake key", []) },
    api: {
      stream: faux.provider.stream,
      streamSimple: (model, context, options) => {
        void options?.onResponse?.({ status: httpStatus, headers: {} }, model);
        return faux.provider.streamSimple(model, context, {
          ...options,
          onResponse: () => {},
        });
      },
    },
  });
  let logs = "";
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      logs += String(chunk);
      callback();
    },
  });
  const app = await createApp({
    home,
    host: "127.0.0.1",
    port: 0,
    allowedHosts: [],
    webDist: join(home, "missing"),
    providers: [provider],
    logger: { stream },
  });
  await app.ready();
  return {
    app,
    home,
    provider,
    faux,
    logs: () => logs,
    setStatus: (status: number) => {
      httpStatus = status;
    },
    cleanup: async () => {
      await app.close();
      await rm(home, { recursive: true, force: true });
    },
  };
}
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
