import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { temporaryHome } from "#support/chord.ts";

const backend = fileURLToPath(new URL("../../", import.meta.url));

/** Runs the supervisor on the fixture entry; resolves with its exit code and what each start recorded. */
async function supervise(mode: "restart" | "fail") {
  const temp = await temporaryHome();
  try {
    const out = join(temp.home, "starts.jsonl");
    const child = spawn(
      process.execPath,
      ["scripts/supervisor.ts", "test/support/supervised.ts"],
      {
        cwd: backend,
        env: { ...process.env, FIXTURE_OUT: out, FIXTURE_MODE: mode },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    const code = await new Promise<number | null>((resolve) =>
      child.once("exit", resolve),
    );
    const starts = (await readFile(out, "utf8"))
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    return { code, starts, output };
  } finally {
    await temp.close();
  }
}

test("a restart passes the conversations to resume to the next server", {
  timeout: 30000,
}, async () => {
  const { code, starts, output } = await supervise("restart");
  assert.equal(code, 0, output);
  assert.deepEqual(starts, [
    { resume: "[]", restarted: null, supervised: "1" },
    { resume: '["a","b"]', restarted: "1", supervised: "1" },
  ]);
  assert.match(output, /Alex: restarted/);
});

test("a server that exits before it is ready stops the supervisor", {
  timeout: 30000,
}, async () => {
  const { code, starts, output } = await supervise("fail");
  assert.equal(code, 1);
  assert.equal(starts.length, 1);
  assert.match(output, /Alex failed to start/);
});
