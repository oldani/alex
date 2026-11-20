import { spawnSync } from "node:child_process";
import { globSync } from "node:fs";
import { performance } from "node:perf_hooks";

const files = globSync("test/**/*.test.ts").sort();
const results = files.map((file) => {
  const start = performance.now();
  const { status, signal, error } = spawnSync(
    process.execPath,
    ["--import", "tsx", "--test", "--test-timeout=15000", file],
    { stdio: "ignore" },
  );
  return {
    file,
    seconds: (performance.now() - start) / 1000,
    status,
    signal,
    error,
  };
});
for (const { file, seconds, status, signal, error } of results.sort(
  (a, b) => b.seconds - a.seconds,
)) {
  const failure =
    status === 0 ? "" : ` (failed: ${error?.message ?? signal ?? status})`;
  console.log(`${seconds.toFixed(2).padStart(7)}s  ${file}${failure}`);
}
