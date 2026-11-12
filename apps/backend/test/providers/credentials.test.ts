import assert from "node:assert/strict";
import test from "node:test";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { fork } from "node:child_process";
import { FileCredentials } from "../../src/app/v1/node/credentials.ts";
import { temporaryHome } from "../support/chord.ts";
test("auth.json: cross-process OAuth refresh holds its file lock across the callback and refreshes exactly once", async (t) => {
  const temp = await temporaryHome();
  t.after(() => temp.close());
  const path = join(temp.home, "auth.json");
  const counts = join(temp.home, "counts");
  const credentials = new FileCredentials(path);
  t.after(() => credentials.close());
  await credentials.modify("faux", async () => ({
    type: "oauth",
    access: "old",
    refresh: "private",
    expires: 0,
  }));
  async function child() {
    const child = fork(
      fileURLToPath(new URL("../support/refresh-process.ts", import.meta.url)),
      [path, counts],
      { execArgv: ["--import", "tsx"], silent: true },
    );
    let stderr = "";
    child.stderr?.on("data", (data) => {
      stderr += String(data);
    });
    await new Promise<void>((resolve, reject) => {
      child.on("error", reject);
      child.on("exit", (code) =>
        code === 0 ? resolve() : reject(new Error(stderr)),
      );
    });
  }
  await Promise.all([child(), child()]);
  assert.equal(await readFile(counts, "utf8"), "refresh\n");
  assert.equal((await stat(path)).mode & 0o777, 0o600);
});
