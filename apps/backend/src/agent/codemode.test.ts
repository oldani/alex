import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, realpath, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createModels } from "@earendil-works/pi-ai/models";
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from "@earendil-works/pi-ai/providers/faux";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type {
  ConversationId,
  LiveState,
  NestedToolSlot,
} from "@earendil-works/pi-durable";
import { decodeId } from "./ids.js";
import { testMeta } from "../testing/test-app.js";
import { NodeExecutionEnv } from "./execution-env.js";
import {
  openAgent,
  createConversation,
  submitInput,
  watchConversation,
} from "./testing.js";

test("codemode scripts call Alex's tools as nested calls shown in pi.live", async (t) => {
  const home = await realpath(await mkdtemp(join(tmpdir(), "alex-codemode-")));
  const faux = fauxProvider();
  const code = [
    'const first = await tools.bash({ command: "sleep 0.3; echo one" });',
    'const second = await tools.bash({ command: "echo two" });',
    "return first.output.trim() + second.output.trim();",
  ].join("\n");
  faux.setResponses([
    fauxAssistantMessage(fauxToolCall("codemode", { code }), {
      stopReason: "toolUse",
    }),
    fauxAssistantMessage("Done"),
  ]);
  const models = createModels();
  models.setProvider(faux.provider);
  const agent = await openAgent({
    home,
    models,
    onReport: (report) => assert.fail(String(report.error)),
    createEnv: (cwd) => new NodeExecutionEnv({ cwd }),
  });
  t.after(async () => {
    await agent.close();
    await rm(home, { recursive: true, force: true });
  });
  const conversation = await createConversation(agent, {
    cwd: home,
    meta: testMeta("codemode"),
    model: { provider: "faux", modelId: "faux-1" },
  });
  const watch = await watchConversation(agent, conversation.id);
  const nested: NestedToolSlot[] = [];
  watch.start(async (call) => {
    if (call.kind !== "value") return;
    const live = call.value.docs["pi.live"] as LiveState | undefined;
    nested.push(...(live?.nestedTools ?? []));
  });
  t.after(() => watch.stop());

  const outcome = await submitInput(agent, conversation.id, "Run a script");
  assert.equal(outcome.status, "done");
  const slot = nested.find((slot) => slot.name === "bash");
  assert.ok(slot, "a nested bash call appears in pi.live.nestedTools");
  assert.match(slot.callId, /\/c\d+$/);
  const handle = await agent
    .get()
    .harness.conversation(
      decodeId<ConversationId>(conversation.id),
      BACKGROUND_CONTEXT,
    );
  assert.ok(handle);
  const page = await handle.entries({}, 20, undefined, BACKGROUND_CONTEXT);
  const result = page.items
    .flatMap((entry) => entry.model ?? [])
    .find((message) => message.role === "toolResult");
  assert.equal(result?.role, "toolResult");
  if (result?.role !== "toolResult") return;
  assert.equal(result.isError, false);
  assert.match(JSON.stringify(result.content), /onetwo/);
  assert.deepEqual(
    (result.details as { calls: { name: string; status: string }[] }).calls.map(
      (call) => [call.name, call.status],
    ),
    [
      ["bash", "ok"],
      ["bash", "ok"],
    ],
  );
});
