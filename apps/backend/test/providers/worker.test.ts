import assert from "node:assert/strict";
import test from "node:test";
import { workerFixture } from "../support/workers.ts";

test("the production provider worker accepts the first conversation message", async (t) => {
  const f = await workerFixture({ realProviderWorker: true });
  t.after(() => f.close());
  const { chat } = await f.create();
  assert.equal(chat.meta.value.model.provider, "faux");
});
