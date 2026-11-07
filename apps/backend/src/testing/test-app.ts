import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createModels } from "@earendil-works/pi-ai/models";
import {
  fauxAssistantMessage,
  fauxProvider,
} from "@earendil-works/pi-ai/providers/faux";
import type { ConversationMeta } from "@alex/protocol";
import { createApp } from "../app.js";

export async function testApp(
  options: { home?: string; webDist?: string } = {},
) {
  const home = options.home ?? (await mkdtemp(join(tmpdir(), "alex-test-")));
  const faux = fauxProvider({
    tokensPerSecond: 5,
    tokenSize: { min: 1, max: 1 },
  });
  faux.setResponses([fauxAssistantMessage("world")]);
  const models = createModels();
  models.setProvider(faux.provider);
  const app = await createApp({
    home,
    host: "127.0.0.1",
    port: 0, // Unused: tests inject requests instead of listening.
    allowedHosts: ["my-pc.tail1234.ts.net"],
    webDist: options.webDist ?? join(home, "no-web-build"),
    models,
    logger: false,
  });
  await app.ready();
  return {
    app,
    home,
    faux,
    async cleanup() {
      await app.close();
      if (!options.home) await rm(home, { recursive: true, force: true });
    },
  };
}

/** Alex metadata for a new test conversation. */
export function testMeta(title: string): ConversationMeta {
  return {
    title,
    projectId: null,
    scratch: false,
    settled: false,
    deletedAt: null,
    createdAt: Date.now(),
  };
}
