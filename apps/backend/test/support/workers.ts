import { uuidv7 } from "@earendil-works/pi-ai";
import { existsSync } from "node:fs";
import { cp, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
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
  CONVERSATIONS_OWNER,
} from "#plugins/conversations/contract.ts";
import {
  expectGranted,
  type ConversationId,
  type ProjectId,
} from "#src/app/v1/index.ts";
import { Chat, Transcript } from "#plugins/chat/contract.ts";
import { conversationId } from "#support/chord.ts";
export async function workerFixture(
  options: {
    responses?: string;
    listen?: boolean;
    port?: number;
    idleMs?: number;
    tokensPerSecond?: number;
    /** Hold all answers, or only these one-based response numbers, until release. */
    gated?: true | readonly number[];
    /** Changes the copied plugins before the server starts. */
    prepare?: (root: string) => Promise<void>;
    supervisor?: Supervisor;
    /** The base code to watch instead of Alex's own. */
    base?: readonly string[];
    updates?: { commands?: UpdateCommands; checkout?: string };
    /** The test makes workers fail: their errors go to `errors` instead of the console. */
    failures?: true;
  } = {},
) {
  const errors: unknown[] = [];
  const temp = await temporaryHome();
  const root = join(temp.home, "plugins");
  await cp(PLUGINS_DIRECTORY, root, { recursive: true });
  const gate = join(temp.home, "faux-answer-");
  // The real providers plugin runs, with faux as its only provider.
  await writeFile(
    join(root, "providers/registry.ts"),
    `
import {fauxProvider,fauxAssistantMessage,fauxToolCall,type FauxResponseFactory,type FauxResponseStep} from "@earendil-works/pi-ai/providers/faux";
import {existsSync,writeFileSync} from "node:fs";
import {setTimeout as delay} from "node:timers/promises";
const faux=fauxProvider({tokensPerSecond:${options.tokensPerSecond ?? 0}});
const responses: FauxResponseStep[] = ${options.responses ?? '["Answer","A useful title","Follow up answer","Continued answer"].map(text=>fauxAssistantMessage(text))'};
const gated = ${JSON.stringify(options.gated ?? [])};
faux.setResponses(responses.map((step, i) => {
  if (gated !== true && !gated.includes(i + 1)) return step;
  const factory: FauxResponseFactory = async (context, options, state, model) => {
    const path = ${JSON.stringify(gate)} + (i + 1);
    const prompt = context.messages.at(-1)?.content;
    const title = typeof prompt === "string" && prompt.startsWith("Give a 3–6 word title");
    if (!title && !existsSync(path)) {
      writeFileSync(path + ".waiting", "");
      while (!existsSync(path)) await delay(10, undefined, {signal: options?.signal});
    }
    return typeof step === "function" ? step(context, options, state, model) : step;
  };
  return factory;
}));
export const PROVIDERS=[faux.provider];
`,
  );
  await options.prepare?.(root);
  const open = async (resume: readonly ConversationId[] = []) => {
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
        ...(options.failures
          ? { onError: (_: string, error: unknown) => errors.push(error) }
          : {}),
      },
    );
    const { client } = await clientOf(server.host);
    const list = expectGranted(
      await client.get(Conversations, {}, ctx),
      ...CONVERSATIONS_OWNER,
    );
    const sidebar = await client.get(
      ConversationListView,
      { view: uuidv7(), scope: "[]" },
      ctx,
    );
    // The sidebar's list runs only while followed: the fixture follows it for its life.
    const following = await sidebar.list.watch(ctx);
    return { server, client, list, sidebar, following };
  };
  let { server, client, list, sidebar, following } = await open();
  /** One branch's transcript of conversation `id`. */
  const transcript = (
    id: ConversationId,
    branch = "1",
    readyTimeout?: number,
  ) =>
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
    /** The host's and workers' errors, with `failures`. */
    errors,
    transcript,
    release: (n = 1) => writeFile(gate + n, ""),
    async waitForGate(signal: AbortSignal, n = 1) {
      while (!existsSync(`${gate}${n}.waiting`))
        await delay(10, undefined, { signal });
    },
    /** Closes the server, as a restart does, and starts a new one on the same home that resumes `resume`. */
    async restart(resume: readonly ConversationId[]) {
      await following.stop();
      await client.close(ctx);
      await server.close();
      ({ server, client, list, sidebar, following } = await open(resume));
    },
    async create(
      content = "Hello",
      options: {
        projectId?: ProjectId;
        worktree?: { base: string; branch: string };
        /** Works in this conversation's folder (its worktree, if it has one). */
        checkout?: ConversationId;
        modelId?: string;
      } = {},
    ) {
      const result = await list.create(
        {
          id: conversationId(),
          projectId: options.projectId ?? null,
          model: { provider: "faux", modelId: options.modelId ?? "faux-1" },
          thinking: "off",
          content,
          requestId: crypto.randomUUID(),
          ...(options.worktree ? { worktree: options.worktree } : {}),
          ...(options.checkout
            ? { checkout: { conversation: options.checkout } }
            : {}),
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
      await following.stop();
      await client.close(ctx);
      await server.close();
      await temp.close();
    },
  };
}
