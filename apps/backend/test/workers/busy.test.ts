import assert from "node:assert/strict";
import test from "node:test";
import { workerFixture } from "#support/workers.ts";
import { ctx } from "#support/chord.ts";
import { until, expectGranted } from "#src/app/v1/index.ts";
import { ConversationStatus, STATUS_OWNER } from "#plugins/status/contract.ts";
test("a busy worker stays alive with no viewers past its idle timeout", async (t) => {
  const f = await workerFixture({ idleMs: 50, gated: true });
  t.after(() => f.close());
  const { conversationId: id } = await f.create();
  const status = expectGranted(
    await f.client.get(ConversationStatus, {}, ctx),
    ...STATUS_OWNER,
  );
  await until(status.statuses, (s) => !!s[id]?.working, ctx);
  await f.client.close(ctx);
  // Several idle timeouts pass while the gated run continues.
  await new Promise((resolve) => setTimeout(resolve, 200));
  assert.equal(
    f.server.workers.workers.state.value[`conversation|${id}`]?.status,
    "running",
  );
});
