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

/**
 * An app with one keyed fake provider. Like real adapters, each request goes
 * through `options.fetch`, so tests decide the HTTP outcome by mocking
 * `globalThis.fetch`.
 */
export async function providerTestApp() {
  const home = await mkdtemp(join(tmpdir(), "alex-providers-"));
  const faux = fauxProvider();
  faux.setResponses(
    Array.from({ length: 10 }, () => async (_context, options) => {
      await options?.fetch?.("https://fake.test/v1/messages");
      return fauxAssistantMessage("ok");
    }),
  );
  const provider = createProvider({
    id: "fake",
    name: "Fake",
    models: faux.provider.getModels().map((m) => ({ ...m, provider: "fake" })),
    auth: { apiKey: envApiKeyAuth("Fake key", []) },
    api: {
      stream: faux.provider.stream,
      streamSimple: faux.provider.streamSimple,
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
    cleanup: async () => {
      await app.close();
      await rm(home, { recursive: true, force: true });
    },
  };
}
