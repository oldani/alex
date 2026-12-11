import { mkdtemp, rm, realpath } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  memoryLinkPair,
  type Host,
  type PluginFacet,
} from "@earendil-works/chord";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { testPlugin, type HostPackages } from "@earendil-works/chord/plugins";
import {
  createHost,
  constant,
  defineFacet,
  Server,
  type AlexPrincipal,
} from "#src/app/v1/index.ts";
import { ServerInfo } from "#src/app/v1/server.ts";
import type { ConversationId, ProjectId } from "#src/hosts/identities.ts";
import { uuidv7 } from "@earendil-works/pi-ai";
import { SERVER_PACKAGES } from "#src/hosts/host-packages.ts";
import { PLUGINS_DIRECTORY } from "#src/hosts/plugins.ts";
export const ctx = BACKGROUND_CONTEXT;
export async function temporaryHome() {
  const home = await realpath(await mkdtemp(join(tmpdir(), "alex-v2-test-")));
  return { home, close: () => rm(home, { recursive: true, force: true }) };
}
function infoFacet(home: string) {
  return defineFacet((host) =>
    host.serve(ServerInfo, () => ({
      home: constant(home),
      port: constant(3000),
      publicUrl: constant(null),
      allowedHosts: constant([]),
      fetchModelCatalogs: constant(false),
      missingFolderPollMs: constant(50),
    })),
  );
}
export async function pluginFixture(
  name: string,
  options: {
    stubs?: PluginFacet<AlexPrincipal>[];
    modules?: HostPackages;
  } = {},
) {
  const temp = await temporaryHome();
  try {
    const plugin = await testPlugin<AlexPrincipal>(
      join(PLUGINS_DIRECTORY, name),
      {
        kind: "server",
        api: { name: "@alex/app", versions: ["v1"] },
        modules: options.modules ?? SERVER_PACKAGES,
        address: Server(),
        principal: { kind: "server" },
        stubs: [
          { name: "@alex/core", facet: infoFacet(temp.home) },
          ...(options.stubs ?? []),
        ],
      },
      ctx,
    );
    return {
      host: plugin.host,
      unserved: () => plugin.unserved(),
      errors: plugin.errors,
      home: temp.home,
      async cleanup() {
        await plugin.close(ctx);
        await temp.close();
      },
    };
  } catch (error) {
    await temp.close();
    throw error;
  }
}
export async function clientOf(
  server: Host<AlexPrincipal>,
  device = "device-a",
) {
  const errors: unknown[] = [];
  const client = createHost({ onError: (error) => errors.push(error) });
  await client.load([], ctx);
  const [a, b] = memoryLinkPair();
  server.accept(a, { principal: { kind: "owner", device } }, ctx);
  client.connect(b, { principal: { kind: "server" } }, ctx);
  return { client, link: a, errors };
}

/** A new conversation's ID, as the page makes one. */
export const conversationId = () => uuidv7() as ConversationId;
/** `value` as a conversation's ID: a fixed one, or one a test makes up to be refused. */
export const asConversationId = (value: string) => value as ConversationId;
/** `value` as a project's ID: a fixed one, or one a test makes up to be refused. */
export const asProjectId = (value: string) => value as ProjectId;
