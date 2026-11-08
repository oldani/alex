import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  fauxAssistantMessage,
  fauxProvider,
  type FauxModelDefinition,
} from "@earendil-works/pi-ai/providers/faux";
import type { AlexConversation } from "../agent/index.js";
import { createApp } from "../app.js";

export async function testApp(
  options: {
    home?: string;
    webDist?: string;
    tokensPerSecond?: number;
    models?: FauxModelDefinition[];
  } = {},
) {
  const home = options.home ?? (await mkdtemp(join(tmpdir(), "alex-test-")));
  const faux = fauxProvider({
    tokensPerSecond: options.tokensPerSecond ?? 5,
    tokenSize: { min: 1, max: 1 },
    ...(options.models ? { models: options.models } : {}),
  });
  faux.setResponses([fauxAssistantMessage("world")]);
  const app = await createApp({
    home,
    host: "127.0.0.1",
    port: 0, // Unused: tests inject requests instead of listening.
    allowedHosts: ["my-pc.tail1234.ts.net"],
    webDist: options.webDist ?? join(home, "no-web-build"),
    providers: [faux.provider],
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
export function testMeta(title: string): AlexConversation {
  return {
    title,
    titleSource: "auto",
    projectId: null,
    scratch: false,
    settled: false,
    deletedAt: null,
    createdAt: Date.now(),
  };
}
