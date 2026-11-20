import { uuidv7 } from "@earendil-works/pi-ai";
import { cp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { openPlugins, PLUGINS_DIRECTORY } from "#src/hosts/plugins.ts";
import { createServer } from "#src/server.ts";
import type { Supervisor } from "#src/hosts/restart.ts";
import type { UpdateCommands } from "#src/hosts/updates.ts";
import { readConfig } from "#src/config.ts";
import { temporaryHome, clientOf, ctx } from "./chord.ts";
import {
  ConversationListView,
  Conversations,
} from "#plugins/conversations/contract.ts";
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
    supervisor?: Supervisor;
    /** The base code to watch instead of Alex's own. */
    base?: readonly string[];
    updates?: { commands?: UpdateCommands; checkout?: string };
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
  const open = async (resume: readonly string[] = []) => {
    const server = await createServer(
      readConfig({
        ALEX_HOME: temp.home,
        PORT: String(options.port ?? 3000),
        // Outside the checkout: applying never builds the web app.
        ALEX_WEB_DIST: join(temp.home, "dist"),
      }),
      {
        listen: options.listen ?? false,
        lock: false,
        fetchModelCatalogs: false,
        plugins: openPlugins(root, options.base ? { base: options.base } : {}),
        resume,
        ...(options.idleMs === undefined ? {} : { idleMs: options.idleMs }),
        ...(options.supervisor ? { supervisor: options.supervisor } : {}),
        ...(options.updates ? { updates: options.updates } : {}),
      },
    );
    const { client } = await clientOf(server.host);
    const list = await client.get(Conversations, {}, ctx);
    if (list.variant !== "owner") throw new Error("Expected owner");
    const sidebar = await client.get(
      ConversationListView,
      { view: uuidv7(), scope: "[]" },
      ctx,
    );
    if (sidebar.variant !== "owner") throw new Error("Expected sidebar owner");
    return { server, client, list, sidebar };
  };
  let { server, client, list, sidebar } = await open();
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
    get server() {
      return server;
    },
    get client() {
      return client;
    },
    get list() {
      return list;
    },
    get sidebar() {
      return sidebar;
    },
    root,
    transcript,
    /** Closes the server, as a restart does, and starts a new one on the same home that resumes `resume`. */
    async restart(resume: readonly string[]) {
      await client.close(ctx);
      await server.close();
      ({ server, client, list, sidebar } = await open(resume));
    },
    async create(
      content = "Hello",
      options: {
        projectId?: string;
        worktree?: { base: string; branch: string };
        modelId?: string;
      } = {},
    ) {
      const result = await list.create(
        {
          id: uuidv7(),
          projectId: options.projectId ?? null,
          model: { provider: "faux", modelId: options.modelId ?? "faux-1" },
          thinking: "off",
          content,
          requestId: crypto.randomUUID(),
          ...(options.worktree ? { worktree: options.worktree } : {}),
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
