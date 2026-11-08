import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createModels } from "@earendil-works/pi-ai/models";
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from "@earendil-works/pi-ai/providers/faux";
import { createRegistry } from "@earendil-works/pi-durable";
import { CodingTools } from "@earendil-works/pi-durable/tools";
import { LocalExecutionEnv } from "@earendil-works/pi-env";
import { createEnvironments } from "../env/environments.js";
import { testMeta } from "../testing/test-app.js";
import { openAgent, createConversation, submitInput } from "./testing.js";

test("a faux bash tool call gets a LocalExecutionEnv in the project's real cwd", async (t) => {
  const home = await realpath(await mkdtemp(join(tmpdir(), "alex-tool-cwd-")));
  const cwd = join(home, "project");
  await mkdir(cwd);
  const faux = fauxProvider();
  faux.setResponses([
    fauxAssistantMessage(
      fauxToolCall("bash", { command: "pwd > tool-cwd.txt" }),
      { stopReason: "toolUse" },
    ),
    fauxAssistantMessage("Done"),
  ]);
  const models = createModels();
  models.setProvider(faux.provider);
  const registry = createRegistry();
  registry.install(CodingTools);
  const environments = createEnvironments((message) => assert.fail(message));
  let environmentsCreated = 0;
  const agent = await openAgent({
    home,
    models,
    registry,
    onReport: (report) => assert.fail(String(report.error)),
    createEnv: (path) => {
      const env = environments.createEnv(path);
      assert.ok(env instanceof LocalExecutionEnv);
      assert.equal(path, cwd);
      environmentsCreated++;
      return env;
    },
  });
  t.after(async () => {
    await agent.close();
    environments.close();
    await rm(home, { recursive: true, force: true });
  });
  const conversation = await createConversation(agent, {
    cwd,
    meta: testMeta("cwd test"),
    model: { provider: "faux", modelId: "faux-1" },
  });
  assert.equal(
    (await submitInput(agent, conversation.id, "Print your cwd")).status,
    "done",
  );
  assert.ok(environmentsCreated > 0);
  assert.equal((await readFile(join(cwd, "tool-cwd.txt"), "utf8")).trim(), cwd);
});
