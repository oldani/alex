import assert from "node:assert/strict";
import test from "node:test";
import { join } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";
import { createPlugins } from "@earendil-works/chord/plugins";
import { remote, method, int, str, obj } from "@earendil-works/chord";
import {
  createHost,
  Server,
  conversationHost,
  until,
  type ConversationId,
} from "#src/app/v1/index.ts";
import type { WorkersError } from "@earendil-works/chord/workers";
import { conversationWorkers } from "#src/hosts/conversation-workers.ts";
import {
  temporaryHome,
  clientOf,
  ctx,
  asConversationId,
} from "#support/chord.ts";
const Probe = remote("alex.test-probe", {
  version: 2,
  params: { conversation: str<ConversationId>() },
  hostAddress: conversationHost,
  methods: {
    pid: method(obj({}), int()),
    say: method(obj({}), str()),
    count: method(obj({}), int()),
  },
});
test("real workers: separate processes, store persistence, idle stop and failed start", async (t) => {
  const temp = await temporaryHome();
  const root = join(temp.home, "plugins");
  await mkdir(join(root, "probe"), { recursive: true });
  await writeFile(
    join(root, "probe/package.json"),
    JSON.stringify({ type: "module" }),
  );
  await writeFile(
    join(root, "probe/worker.ts"),
    `
import {defineFacet,local,remote,method,int,str,obj,conversationHost} from "@alex/app/v1";
import {HarnessConfig,harnessOf} from "@alex/app/v1/worker";
import {createModels} from "@earendil-works/pi-ai";
import {ROOT_CONVERSATION_ID} from "@earendil-works/pi-durable";
const Config=local("alex.test-config",{version:1,params:{},members:{}});
const Probe=remote("alex.test-probe",{version:2,params:{conversation:str()},hostAddress:conversationHost,methods:{pid:method(obj({}),int()),say:method(obj({}),str()),count:method(obj({}),int())}});
export default defineFacet(host=>{
 host.serve(Config,(_,self)=>{const models=createModels();self.contribute(HarnessConfig,{models:()=>models,settings:()=>({})});return {};});
 host.serve(Probe,(_,principal,self)=>{const harness=harnessOf(self);return {pid:async()=>process.pid,count:async(_,ctx)=>{const c=await harness().durable.conversation(ROOT_CONVERSATION_ID,ctx);return (await c.entries({},100,undefined,ctx)).items.filter(e=>e.kind==="test.note").length;},say:async(_,ctx)=>{const c=await harness().durable.conversation(ROOT_CONVERSATION_ID,ctx);await (await c.submit({type:"write",entry:{kind:"test.note",data:{text:"persisted"}}},ctx)).wait(ctx);return "ok";}};});
});`,
  );
  const plugins = createPlugins(
    {
      roots: [{ path: root, required: true }],
      api: { name: "@alex/app", versions: ["v1"] },
      kinds: {
        server: { platform: "node", hostPackages: [] },
        worker: {
          platform: "node",
          hostPackages: [
            "@alex/app/v1",
            "@alex/app/v1/worker",
            "@earendil-works/pi-ai",
            "@earendil-works/pi-durable",
          ],
        },
      },
      onError: console.error,
    },
    ctx,
  );
  const host = createHost({
    address: Server(),
    principal: { kind: "server" },
    onError: () => {},
  });
  const failures: WorkersError[] = [];
  const workers = conversationWorkers(
    host,
    plugins,
    temp.home,
    async (id) => {
      if (id === "missing") throw new Error("missing row");
      return {
        title: "Test",
        titleSource: "auto",
        settled: false,
        cwd: temp.home,
        projectId: null,
        scratch: true,
        model: { provider: "test", modelId: "test" },
        thinking: "off",
      };
    },
    {
      checkout: temp.home,
      store: undefined,
      idleMs: 300,
      // The failed start below is expected: collect it instead of printing it.
      onError: (error) => failures.push(error),
    },
  );
  let client: ReturnType<typeof createHost> | undefined;
  t.after(async () => {
    await client?.close(ctx);
    await workers.close(ctx);
    await host.close(ctx);
    await plugins.close();
    await temp.close();
  });
  await plugins.load(host, { kind: "server", core: [], modules: {} }, ctx);
  client = (await clientOf(host)).client;
  const one = await client.get(
    Probe,
    { conversation: asConversationId("one") },
    ctx,
  );
  const two = await client.get(
    Probe,
    { conversation: asConversationId("two") },
    ctx,
  );
  assert.notEqual(await one.pid({}, ctx), await two.pid({}, ctx));
  assert.equal(await one.say({}, ctx), "ok");
  const originalPid = await one.pid({}, ctx);
  assert.equal(await one.count({}, ctx), 1);
  assert.equal(await two.count({}, ctx), 0);
  const bad = client.hold(
    Probe,
    { conversation: asConversationId("missing") },
    ctx,
  );
  const state = await until(bad.state, (s) => s.kind === "failed", ctx);
  assert.equal(state.kind, "failed");
  assert.ok(
    failures.some(
      (e) => e.kind === "worker_failed" && e.address === "conversation|missing",
    ),
  );
  bad.release();
  await client.close(ctx);
  client = undefined;
  await until(
    workers.workers.state,
    (s) => Object.keys(s).every((k) => s[k]?.status === "failed"),
    ctx,
  );
  client = (await clientOf(host)).client;
  const reopened = await client.get(
    Probe,
    { conversation: asConversationId("one") },
    ctx,
  );
  assert.notEqual(await reopened.pid({}, ctx), originalPid);
  assert.equal(await reopened.count({}, ctx), 1);
});
