import assert from "node:assert/strict";
import test from "node:test";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { Connection, LocalExecutionEnv } from "@earendil-works/pi-env";
import { createEnvironments } from "../../src/harness/environments.ts";

test("daemon startup failure warns once and falls back without listFiles", async (t) => {
  t.mock.method(Connection.prototype, "info", async () => {
    throw new Error("daemon cannot start");
  });
  const warnings: string[] = [];
  const environments = createEnvironments((message) => warnings.push(message));
  t.after(() => environments.close());
  const first = environments.createEnv("/");
  const result = await first.listFiles?.(".", undefined, BACKGROUND_CONTEXT);
  assert.ok(result && !result.ok && result.error.code === "not_supported");
  const fallback = environments.createEnv("/");
  assert.equal(fallback instanceof LocalExecutionEnv, false);
  assert.equal(fallback.listFiles, undefined);
  assert.equal(warnings.length, 1);
  const pwd = await fallback.exec(["pwd"], undefined, BACKGROUND_CONTEXT);
  assert.ok(pwd.ok && pwd.value.exitCode === 0);
});
