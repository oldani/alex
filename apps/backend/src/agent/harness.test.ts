import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai/models";
import { createRegistry, defineExtension } from "@earendil-works/pi-durable";
import { testMeta } from "../testing/test-app.js";
import { NodeExecutionEnv } from "./execution-env.js";
import { openAgent } from "./harness.js";
import {
  createConversation,
  listConversations,
  submitInput,
} from "./testing.js";

async function until(check: () => boolean) {
  const deadline = Date.now() + 4000;
  while (!check()) {
    if (Date.now() > deadline) throw new Error("Timed out");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

async function failingAgent(t: test.TestContext, windowMs: number) {
  const home = await mkdtemp(join(tmpdir(), "alex-failure-"));
  const registry = createRegistry();
  const control = { broken: false };
  const reports: unknown[] = [];
  const agent = await openAgent({
    home,
    models: createModels(),
    createEnv: (cwd) => new NodeExecutionEnv({ cwd }),
    onReport: (r) => reports.push(r),
    reopen: { delayMs: 20, windowMs },
    registry: {
      snapshot() {
        if (control.broken) throw new Error("test registry failure");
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
    meta: testMeta("Recovered"),
  });
  let failures = 0;
  agent.onFailed(() => failures++);
  /** Breaks the registry, triggers scheduling, and waits for the harness to fail. */
  async function breakOnce() {
    const before = failures;
    const original = agent.get().harness;
    control.broken = true;
    registry.install(defineExtension({ name: `trigger-${before}` }));
    void submitInput(agent, conversation.id, "trigger").catch(() => {});
    await until(() => failures > before);
    assert.equal((await original.closed).kind, "failed");
    return original;
  }
  /** Waits until a new harness replaced `original`. */
  async function recovered(original: unknown) {
    await until(() => {
      try {
        return agent.get().harness !== original;
      } catch {
        return false;
      }
    });
  }
  return { agent, control, reports, breakOnce, recovered };
}

test("harness fails, reopens, and recovers the index", async (t) => {
  const { agent, control, breakOnce, recovered } = await failingAgent(
    t,
    60_000,
  );
  const original = await breakOnce();
  assert.throws(() => listConversations(agent), /Agent storage failed/);
  control.broken = false;
  await recovered(original);
  assert.equal(listConversations(agent)[0]?.title, "Recovered");
  await agent.get().harness.waitForIdle(BACKGROUND_CONTEXT);
});

test("a failed reopen keeps the failure available and does not retry", async (t) => {
  const { agent, reports, breakOnce } = await failingAgent(t, 60_000);
  await breakOnce();
  const sleep = () => new Promise((resolve) => setTimeout(resolve, 150));
  await sleep(); // Past the one reopen attempt (20 ms).
  assert.throws(() => listConversations(agent), /test registry failure/);
  const count = reports.length;
  await sleep();
  assert.equal(reports.length, count, "must not retry forever");
});

test("a later failure, outside the retry window, is retried again", async (t) => {
  const { agent, control, breakOnce, recovered } = await failingAgent(t, 0);
  for (let i = 0; i < 2; i++) {
    const original = await breakOnce();
    control.broken = false;
    await recovered(original);
  }
  assert.equal(listConversations(agent)[0]?.title, "Recovered");
  await agent.get().harness.waitForIdle(BACKGROUND_CONTEXT);
});
