import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { memoryLinkPair } from "@earendil-works/chord";
import {
  createHost,
  expectGranted,
  type ConversationId,
} from "#src/app/v1/index.ts";
import { Mcp, MCP_OWNER, MCP_WORKER } from "#plugins/mcp/contract.ts";
import { ctx } from "./chord.ts";
import { workerFixture } from "./workers.ts";

/** The stdio MCP server the tests configure. */
export const MCP_FIXTURE = fileURLToPath(
  new URL("./mcp-server.mjs", import.meta.url),
);

/** Short MCP waits: views linger 100 ms, reconnects start at 50 ms. */
const TIMING = `
export const VIEW_LINGER_MS = 100;
export const RECONNECT = { firstMs: 50, maxMs: 200, stableMs: 1000 };
export const SIGN_IN_TIMEOUT_MS = 60_000;
export const FIRST_LIST_WAIT_MS = 10_000;
`;

/** A server whose MCP plugin waits briefly, with the owner's `Mcp` view and worker views on demand. */
export async function mcpFixture(
  options: Parameters<typeof workerFixture>[0] = {},
) {
  const f = await workerFixture({
    ...options,
    prepare: async (root) => {
      await writeFile(join(root, "mcp/timing.ts"), TIMING);
      await options.prepare?.(root);
    },
  });
  const owner = expectGranted(await f.client.get(Mcp, {}, ctx), ...MCP_OWNER);
  return {
    ...f,
    owner,
    /** `Mcp` as conversation `conversation`'s worker of `generation` sees it, over its own link. */
    async worker(conversation: ConversationId, generation = 1) {
      const client = createHost({ onError: () => {} });
      await client.load([], ctx);
      const [a, b] = memoryLinkPair();
      f.server.host.accept(
        a,
        { principal: { kind: "worker", conversation, generation } },
        ctx,
      );
      client.connect(b, { principal: { kind: "server" } }, ctx);
      const view = expectGranted(await client.get(Mcp, {}, ctx), ...MCP_WORKER);
      return {
        view,
        /** Calls `tool` of the instance of `server` the worker lists now, as its tools do. */
        call: (
          server: string,
          tool: string,
          args: Record<string, string> = {},
          instance = view.leased.value.find((i) => i.server === server)?.id ??
            "",
        ) => view.call({ server, instance, tool, args }, ctx),
        close: () => client.close(ctx),
      };
    },
  };
}

/** A stdio entry of the fixture server. */
export const fixtureEntry = (env: Record<string, string> = {}) => ({
  command: process.execPath,
  args: [MCP_FIXTURE],
  env,
});
