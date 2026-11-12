import assert from "node:assert/strict";
import test from "node:test";
import { pluginFixture, clientOf, ctx } from "../../src/testing/chord.ts";
import { Settings } from "./contract.ts";
test("settings plugin: validated settings are committed before the answer and shared by owners", async (t) => {
  const fixture = await pluginFixture("settings");
  t.after(() => fixture.cleanup());
  const a = await clientOf(fixture.host);
  t.after(() => a.client.close(ctx));
  const b = await clientOf(fixture.host, "device-b");
  t.after(() => b.client.close(ctx));
  const settings = await a.client.get(Settings, {}, ctx);
  if (settings.variant !== "owner") throw new Error("Expected owner");
  const other = await b.client.get(Settings, {}, ctx);
  if (other.variant !== "owner") throw new Error("Expected owner");
  assert.equal(settings.values.value.showThinking, false);
  await settings.set({ key: "showThinking", value: true }, ctx);
  assert.equal(settings.values.value.showThinking, true);
  assert.equal(other.values.value.showThinking, true);
  await settings.set(
    { key: "defaultModel", value: { provider: "faux", modelId: "fixture" } },
    ctx,
  );
  assert.equal(settings.values.value.defaultModel?.provider, "faux");
  await assert.rejects(
    settings.set({ key: "defaultThinking", value: "wrong" } as never, ctx),
    /invalid|schema|value/i,
  );
  await assert.rejects(
    settings.set(
      {
        key: "retry",
        value: { maxRetries: -1, baseDelayMs: 1, maxAgentDelayMs: 1 },
      },
      ctx,
    ),
  );
  assert.deepEqual(fixture.unserved(), []);
  assert.deepEqual(fixture.errors, []);
});
