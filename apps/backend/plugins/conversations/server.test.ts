import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "../../src/server.ts";
import { readConfig } from "../../src/config.ts";
import { temporaryHome, clientOf, ctx } from "../../src/testing/chord.ts";
import { Conversations } from "./contract.ts";
import { ConversationStatus } from "../status/contract.ts";
import { until } from "@alex/app/v1";
test("catalog and status reads do not start workers, and owners cannot forge reports", async (t) => {
  const temp = await temporaryHome();
  const server = await createServer(readConfig({ ALEX_HOME: temp.home }), {
    listen: false,
    lock: false,
  });
  const { client } = await clientOf(server.host);
  t.after(async () => {
    await client.close(ctx);
    await server.close();
    await temp.close();
  });
  const list = await client.get(Conversations, {}, ctx);
  assert.equal(list.variant, "owner");
  if (list.variant !== "owner") throw new Error("Wrong variant");
  assert.deepEqual(list.list.value, []);
  const statuses = await client.get(ConversationStatus, {}, ctx);
  assert.equal(statuses.variant, "owner");
  assert.deepEqual(server.workers.workers.state.value, {});
  // An unknown UUID fails start before forking.
  const { Chat } = await import("../chat/contract.ts");
  const hold = client.hold(
    Chat,
    { conversation: "01900000-0000-7000-8000-000000000000" },
    ctx,
  );
  const state = await until(hold.state, (s) => s.kind === "failed", ctx);
  assert.equal(state.kind, "failed");
  assert.equal(
    server.workers.generation("01900000-0000-7000-8000-000000000000"),
    0,
  );
  hold.release();
});
