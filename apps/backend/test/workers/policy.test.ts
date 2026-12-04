import assert from "node:assert/strict";
import test from "node:test";
import { workerFixture } from "#support/workers.ts";
import { ctx } from "#support/chord.ts";
import { until } from "#src/app/v1/index.ts";
test("six crashes stop automatic restarts; Retry restarts held workers", async (t) => {
  // The crashes report each exit: collected, not printed.
  const f = await workerFixture({ failures: true });
  t.after(() => f.close());
  const { conversationId: id } = await f.create();
  const states = f.server.workers.workers.state,
    key = `conversation|${id}`;
  for (let crash = 0; crash < 6; crash++) {
    await until(states, (s) => s[key]?.status === "running", ctx);
    const state = states.value[key];
    assert.ok(state && state.status === "running");
    const generation = f.server.workers.generation(id);
    process.kill(state.pid, "SIGKILL");
    if (crash < 5)
      await until(
        states,
        (s) =>
          s[key]?.status === "running" &&
          f.server.workers.generation(id) > generation,
        ctx,
      );
    else await until(states, (s) => s[key]?.status === "failed", ctx);
  }
  const generation = f.server.workers.generation(id);
  // Failed until Retry: no automatic start bumps the generation.
  assert.equal(states.value[key]?.status, "failed");
  assert.equal(f.server.workers.generation(id), generation);
  await f.list.retryWorker({ id }, ctx);
  await until(
    states,
    (s) =>
      s[key]?.status === "running" &&
      f.server.workers.generation(id) > generation,
    ctx,
  );
});
