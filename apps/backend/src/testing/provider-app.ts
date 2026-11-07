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
