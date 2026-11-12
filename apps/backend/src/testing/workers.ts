import { uuidv7 } from "@earendil-works/pi-ai";
import { cp, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { openPlugins, PLUGINS_DIRECTORY } from "../hosts/plugins.ts";
import { createServer } from "../server.ts";
import { readConfig } from "../config.ts";
import { temporaryHome, clientOf, ctx } from "./chord.ts";
import { Conversations } from "../../plugins/conversations/contract.ts";
import { Chat } from "../../plugins/chat/contract.ts";
export async function workerFixture(
  options: {
    responses?: string;
    listen?: boolean;
    port?: number;
    idleMs?: number;
    tokensPerSecond?: number;
  } = {},
) {
  const temp = await temporaryHome();
  const root = join(temp.home, "plugins");
  await cp(PLUGINS_DIRECTORY, root, {
    recursive: true,
    filter: (path) => !path.endsWith(".test.ts"),
  });
  await writeFile(
    join(root, "providers/worker.ts"),
    `
import {defineFacet,local} from "@alex/app/v1";
import {HarnessConfig} from "@alex/app/v1/worker";
import {createModels} from "@earendil-works/pi-ai";
import {fauxProvider,fauxAssistantMessage,fauxToolCall} from "@earendil-works/pi-ai/providers/faux";
const Config=local("alex.test-models",{version:1,params:{},members:{}});
export default defineFacet(host=>host.serve(Config,(_,self)=>{
 const faux=fauxProvider({tokensPerSecond:${options.tokensPerSecond ?? 40}});
 faux.setResponses(${options.responses ?? '[fauxAssistantMessage("A deliberately slow streamed answer with enough words to exercise concurrent sends and worker restarts."),fauxAssistantMessage("A useful title"),fauxAssistantMessage("Follow up answer"),fauxAssistantMessage("Continued answer")]'});
 const models=createModels();models.setProvider(faux.provider);
 self.contribute(HarnessConfig,{default:{models:()=>models,settings:()=>({retry:{maxRetries:3,baseDelayMs:1},toolExecution:"parallel"})}});
 return {};
}));
`,
  );
  const server = await createServer(
    readConfig({ ALEX_HOME: temp.home, PORT: String(options.port ?? 3000) }),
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
  return {
    ...temp,
    server,
    client,
    list,
    root,
    async create(content = "Hello") {
      const result = await list.create(
        {
          id: uuidv7(),
          projectId: null,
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
      };
    },
    async close() {
      await client.close(ctx);
      await server.close();
      await temp.close();
    },
  };
}
