import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai/models";
import { createRegistry, defineExtension } from "@earendil-works/pi-durable";
import { openAgent } from "./harness.js";
import { createConversation, listConversations, submitInput } from "./index.js";
async function until(check: () => boolean) {
  const deadline = Date.now() + 4000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error("Timed out");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}
for (const recover of [true, false]) {
  test(`harness fails, reopens once, and ${recover ? "recovers the index" : "keeps the failure available"}`, async (t) => {
    const home = await mkdtemp(join(tmpdir(), "alex-failure-"));
    const registry = createRegistry();
    let broken = false;
    const reports: unknown[] = [];
    const agent = await openAgent({
      home,
      models: createModels(),
      onReport: (r) => reports.push(r),
      registry: {
        snapshot() {
          if (broken) throw new Error("test registry failure");
          return registry.snapshot();
        },
        subscribe: (listener) => registry.subscribe(listener),
      },
    });
    t.after(async () => {
      await agent.close();
      await rm(home, { recursive: true, force: true });
    });
    const conversation = await createConversation(agent, {
      cwd: home,
      meta: {
        title: "Recovered",
        projectId: null,
        scratch: false,
        settled: false,
        deletedAt: null,
        createdAt: 1,
      },
    });
    const original = agent.get().harness;
    let failed = false;
    agent.onFailed(() => {
      failed = true;
    });
    broken = true;
    registry.install(defineExtension({ name: "trigger" }));
    void submitInput(agent, conversation.id, "trigger scheduling").catch(
      () => {},
    );
    await until(() => failed);
    assert.throws(() => listConversations(agent), /Agent storage failed/);
    assert.equal((await original.closed).kind, "failed");
    if (recover) {
      broken = false;
      await until(() => {
        try {
          return agent.get().harness !== original;
        } catch {
          return false;
        }
      });
      assert.equal(listConversations(agent)[0]?.title, "Recovered");
      await agent.get().harness.waitForIdle(BACKGROUND_CONTEXT);
    } else {
      await new Promise((resolve) => setTimeout(resolve, 1300));
      const count = reports.length;
      assert.throws(() => listConversations(agent), /test registry failure/);
      await new Promise((resolve) => setTimeout(resolve, 1200));
      assert.equal(reports.length, count, "must not retry forever");
    }
  });
}
