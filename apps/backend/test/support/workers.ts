import { uuidv7 } from "@earendil-works/pi-ai";
import { cp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { openPlugins, PLUGINS_DIRECTORY } from "#src/hosts/plugins.ts";
import { createServer } from "#src/server.ts";
import { readConfig } from "#src/config.ts";
import { temporaryHome, clientOf, ctx } from "./chord.ts";
import { Conversations } from "#plugins/conversations/contract.ts";
import { Chat, Transcript } from "#plugins/chat/contract.ts";
export async function workerFixture(
  options: {
    responses?: string;
    listen?: boolean;
    port?: number;
    idleMs?: number;
    tokensPerSecond?: number;
    /** Changes the copied plugins before the server starts. */
    prepare?: (root: string) => Promise<void>;
  } = {},
) {
  const temp = await temporaryHome();
  const root = join(temp.home, "plugins");
  await cp(PLUGINS_DIRECTORY, root, { recursive: true });
  // The real providers plugin runs, with faux as its only provider.
  await writeFile(
    join(root, "providers/registry.ts"),
    `
import {fauxProvider,fauxAssistantMessage,fauxToolCall} from "@earendil-works/pi-ai/providers/faux";
const faux=fauxProvider({tokensPerSecond:${options.tokensPerSecond ?? 40}});
faux.setResponses(${options.responses ?? '[fauxAssistantMessage("A deliberately slow streamed answer with enough words to exercise concurrent sends and worker restarts."),fauxAssistantMessage("A useful title"),fauxAssistantMessage("Follow up answer"),fauxAssistantMessage("Continued answer")]'});
export const PROVIDERS=[faux.provider];
`,
  );
  await options.prepare?.(root);
  const server = await createServer(
    readConfig({
      ALEX_HOME: temp.home,
      PORT: String(options.port ?? 3000),
      ALEX_MODEL_CATALOG_URL: "off",
    }),
    {
      listen: options.listen ?? false,
      lock: false,
      plugins: openPlugins(root),
      ...(options.idleMs === undefined ? {} : { idleMs: options.idleMs }),
    },
  );
  const { client } = await clientOf(server.host);
  const list = await client.get(Conversations, {}, ctx);
  if (list.variant !== "owner") throw new Error("Expected owner");
  /** One branch's transcript of conversation `id`. */
  const transcript = (id: string, branch = "1", readyTimeout?: number) =>
    client.get(
      Transcript,
      { conversation: id, branch },
      ctx,
      readyTimeout === undefined ? {} : { readyTimeout },
    );
  return {
    ...temp,
    server,
    client,
    list,
    root,
    transcript,
    async create(content = "Hello", options: { projectId?: string } = {}) {
      const result = await list.create(
        {
          id: uuidv7(),
          projectId: options.projectId ?? null,
          model: { provider: "faux", modelId: "faux-1" },
          thinking: "off",
          content,
          requestId: crypto.randomUUID(),
        },
        ctx,
      );
      return {
        ...result,
        chat: await client.get(
          Chat,
          { conversation: result.conversationId },
          ctx,
        ),
        /** The original branch's transcript. */
        transcript: await transcript(result.conversationId),
      };
    },
    async close() {
      await client.close(ctx);
      await server.close();
      await temp.close();
    },
  };
}
