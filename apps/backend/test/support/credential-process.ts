import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { LockedFile } from "#src/app/v1/node/locked-file.ts";

const [path, operation] = process.argv.slice(2);
if (!path) throw new Error("Missing credentials path");
const file = new LockedFile(path);
if (operation === "lock") {
  await file.withLockAsync(async () => {
    process.send?.("ready");
    await new Promise<void>((resolve) => process.once("disconnect", resolve));
    return { result: undefined };
  });
} else if (operation === "read") {
  let reading = true;
  process.once("message", () => {
    reading = false;
  });
  do {
    const content = file.read();
    assert.ok(content);
    const key: string = JSON.parse(content).faux.key;
    assert.ok(key === "a".repeat(64_000) || key === "b".repeat(64_000));
    if (!process.send) throw new Error("Missing IPC");
    process.send("read");
    await delay(0);
  } while (reading);
  process.disconnect?.();
} else {
  throw new Error("Unknown operation");
}
await file.close();
