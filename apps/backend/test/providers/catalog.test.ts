import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { createProvider } from "@earendil-works/pi-ai/models";
import { envApiKeyAuth } from "@earendil-works/pi-ai";
import { fauxProvider } from "@earendil-works/pi-ai/providers/faux";
import { temporaryHome } from "#support/chord.ts";
import { withRemoteCatalog } from "#plugins/providers/catalog.ts";
import { createProviderService } from "#plugins/providers/service.ts";

test("the server fetches a connected provider's catalog, and workers read the cache", async (t) => {
  const temp = await temporaryHome();
  const faux = fauxProvider();
  const bundled = faux.provider
    .getModels()
    .map((m) => ({ ...m, provider: "fake" }));
  const base = createProvider({
    id: "fake",
    name: "Fake",
    models: bundled,
    api: {
      stream: faux.provider.stream,
      streamSimple: faux.provider.streamSimple,
    },
    auth: { apiKey: envApiKeyAuth("Fake key", []) },
  });
  const [first] = bundled;
  assert.ok(first);
  const released = { ...first, id: "fake-next", name: "Fake Next" };
  let status = 200;
  const requests: string[] = [];
  const fetch = (async (url: URL) => {
    requests.push(url.pathname);
    return new Response(JSON.stringify([released]), {
      status,
      headers: { "last-modified": new Date(1000).toUTCString() },
    });
  }) as typeof globalThis.fetch;
  const paths = {
    path: join(temp.home, "auth.json"),
    catalogPath: join(temp.home, "model-catalog.json"),
  };
  const server = createProviderService({
    ...paths,
    providers: [withRemoteCatalog(base, { generatedAt: 0, fetch })],
    fetchCatalogs: true,
  });
  t.after(async () => {
    await server.close();
    await temp.close();
  });
  await server.start();
  assert.deepEqual(requests, [], "an unconnected provider fetches nothing");

  const fetched = new Promise<void>((resolve) =>
    server.subscribe((value) => {
      if (value.models.some((m) => m.id === "fake-next")) resolve();
    }),
  );
  await server.saveApiKey("fake", "key");
  await fetched;
  assert.deepEqual(requests, ["/api/models/providers/fake"]);

  // The in-memory catalog is published before the cache write can finish.
  const signal = AbortSignal.timeout(4_000);
  for (;;) {
    const contents = await readFile(paths.catalogPath, "utf8").catch(() => "");
    if (contents.includes('"fake-next"')) break;
    await delay(10, undefined, { signal });
  }
  const worker = createProviderService({
    ...paths,
    providers: [
      withRemoteCatalog(base, {
        generatedAt: 0,
        fetch: () => Promise.reject(new Error("workers never fetch")),
      }),
    ],
  });
  t.after(() => worker.close());
  await worker.start();
  assert.equal(worker.models.getModel("fake", "fake-next")?.name, "Fake Next");

  // A failed manual refresh reports the provider and keeps the cached catalog.
  status = 500;
  assert.deepEqual(await server.updateCatalogs({ force: true }), ["fake"]);
  assert.ok(server.snapshot.models.some((m) => m.id === "fake-next"));
});
