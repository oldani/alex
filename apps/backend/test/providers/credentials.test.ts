import assert from "node:assert/strict";
import test from "node:test";
import { readFile, stat, utimes, writeFile } from "node:fs/promises";
import { once } from "node:events";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { fork } from "node:child_process";
import { FileCredentials } from "#src/app/v1/node/credentials.ts";
import { temporaryHome } from "#support/chord.ts";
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

function credentialProcess(path: string, operation: "read" | "lock") {
  return fork(
    fileURLToPath(new URL("../support/credential-process.ts", import.meta.url)),
    [path, operation],
    { execArgv: ["--import", "tsx"] },
  );
}

test("auth.json readers see complete credentials during cross-process writes", async (t) => {
  const temp = await temporaryHome();
  t.after(() => temp.close());
  const path = join(temp.home, "auth.json");
  const credentials = new FileCredentials(path);
  t.after(() => credentials.close());
  const write = (letter: string) =>
    credentials.modify("faux", async () => ({
      type: "api_key",
      key: letter.repeat(64_000),
    }));
  await write("a");
  const child = credentialProcess(path, "read");
  t.after(() => {
    child.kill();
  });
  const exit = once(child, "exit");
  const nextRead = () =>
    Promise.race([
      once(child, "message"),
      exit.then(() => assert.fail("Reader exited before reading")),
    ]);
  await nextRead();
  for (let i = 0; i < 20; i++) {
    await Promise.all([nextRead(), write(i % 2 ? "a" : "b")]);
  }
  child.send("stop");
  assert.deepEqual(await exit, [0, null]);
});

test("a dead writer does not block reads and its lock and temporary file are reclaimed", async (t) => {
  const temp = await temporaryHome();
  t.after(() => temp.close());
  const path = join(temp.home, "auth.json");
  const credentials = new FileCredentials(path);
  t.after(() => credentials.close());
  assert.deepEqual(await credentials.list(), []);
  const write = (key: string, signal?: AbortSignal) =>
    credentials.modify(
      "faux",
      async () => ({ type: "api_key", key }),
      signal ? { signal } : undefined,
    );
  await write("old");
  const child = credentialProcess(path, "lock");
  t.after(() => {
    child.kill();
  });
  const exit = once(child, "exit");
  await Promise.race([
    once(child, "message"),
    exit.then(() => assert.fail("Writer exited before locking")),
  ]);
  child.kill("SIGKILL");
  assert.deepEqual(await exit, [null, "SIGKILL"]);
  assert.deepEqual(
    await credentials.read("faux", { signal: AbortSignal.timeout(500) }),
    { type: "api_key", key: "old" },
  );
  // Age the orphan instead of waiting on proper-lockfile's clock.
  const stale = new Date(Date.now() - 5_100);
  await utimes(`${path}.lock`, stale, stale);
  const orphan = `${path}.${child.pid}.orphan.tmp`;
  await writeFile(orphan, "abandoned", { mode: 0o600 });
  await write("new", AbortSignal.timeout(1_000));
  assert.deepEqual(await credentials.read("faux"), {
    type: "api_key",
    key: "new",
  });
  await assert.rejects(stat(orphan), { code: "ENOENT" });
});
