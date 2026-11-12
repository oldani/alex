import assert from "node:assert/strict";
import test from "node:test";
import { workerFixture } from "../support/workers.ts";
import { ctx } from "../support/chord.ts";
import { until } from "../../src/app/v1/index.ts";
import { ConversationStatus } from "../../plugins/status/contract.ts";
test("a busy worker stays alive with no viewers past its idle timeout", {
  timeout: 15000,
}, async (t) => {
  const f = await workerFixture({ idleMs: 300, tokensPerSecond: 1 });
  t.after(() => f.close());
  const { conversationId: id } = await f.create();
  const status = await f.client.get(ConversationStatus, {}, ctx);
  if (status.variant !== "owner") throw new Error("Expected owner");
  await until(status.statuses, (s) => !!s[id]?.working, ctx);
  await f.client.close(ctx);
  // Several idle timeouts pass while the slow run continues.
  await new Promise((resolve) => setTimeout(resolve, 1300));
  assert.equal(
    f.server.workers.workers.state.value[`conversation|${id}`]?.status,
    "running",
  );
});
