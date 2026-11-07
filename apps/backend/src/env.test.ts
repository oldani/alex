import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { LocalExecutionEnv } from "@earendil-works/pi-env";
import { createEnvironments } from "./env/environments.js";

test("local environments execute in cwd and listFiles respects gitignore", async (t) => {
  const path = await realpath(await mkdtemp(join(tmpdir(), "alex-env-")));
  const envs = createEnvironments((message) => assert.fail(message));
  t.after(async () => {
    envs.close();
    await rm(path, { recursive: true, force: true });
  });
  const env = envs.createEnv(path);
  assert.ok(env instanceof LocalExecutionEnv);
  let output = "";
  const result = await env.exec(
    ["pwd"],
    {
      onOutput: (chunk) => {
        output += chunk;
      },
    },
    BACKGROUND_CONTEXT,
  );
  assert.ok(result.ok);
  assert.equal(output.trim(), path);
  await env.exec(["git", "init"], undefined, BACKGROUND_CONTEXT);
  await writeFile(join(path, ".gitignore"), "ignored.txt\n");
  await writeFile(join(path, "ignored.txt"), "ignored");
  await writeFile(join(path, "visible.txt"), "visible");
  const listing = await env.listFiles?.(".", undefined, BACKGROUND_CONTEXT);
  assert.ok(listing?.ok);
  assert.ok(
    listing.value.entries.some((entry) => entry.path === "visible.txt"),
  );
  assert.ok(
    !listing.value.entries.some((entry) => entry.path === "ignored.txt"),
  );
});
