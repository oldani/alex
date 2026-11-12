import assert from "node:assert/strict";
import test from "node:test";
import { readFile, writeFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { fork } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { FileCredentials } from "./credentials.ts";
import { temporaryHome } from "../../../testing/chord.ts";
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
      fileURLToPath(new URL("./testing/refresh-process.ts", import.meta.url)),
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
test("credentials keep the last good file, refuse corrupt writes, honor cancellation, and never interpret keys as commands", async (t) => {
  const temp = await temporaryHome();
  t.after(() => temp.close());
  const path = join(temp.home, "auth.json");
  const a = new FileCredentials(path);
  const b = new FileCredentials(path);
  t.after(() => a.close());
  t.after(() => b.close());
  await a.modify("literal", async () => ({
    type: "api_key",
    key: "!echo secret",
  }));
  assert.equal((await a.read("literal"))?.type, "api_key");
  await writeFile(path, "not JSON");
  await assert.rejects(a.reload());
  assert.equal((await a.read("literal"))?.type, "api_key");
  await assert.rejects(
    a.modify("literal", async () => ({ type: "api_key", key: "overwrite" })),
  );
  assert.equal(await readFile(path, "utf8"), "not JSON");
  await writeFile(path, "{}");
  let entered: () => void = () => {};
  const started = new Promise<void>((resolve) => {
    entered = resolve;
  });
  let release: () => void = () => {};
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  const abort = new AbortController();
  const first = a.modify(
    "slow",
    async () => {
      entered();
      await wait;
      return { type: "api_key", key: "do-not-write" };
    },
    { signal: abort.signal },
  );
  await started;
  abort.abort();
  await assert.rejects(first);
  let refreshed = false;
  const second = b.modify("other", async () => {
    refreshed = true;
    return { type: "api_key", key: "other" };
  });
  await delay(40);
  assert.equal(refreshed, false);
  release();
  await second;
  assert.equal(await b.read("slow"), undefined);
  assert.equal((await b.read("other"))?.type, "api_key");
  await b.delete("other");
  assert.deepEqual(await b.list(), []);
});
