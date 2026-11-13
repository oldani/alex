import { execFile } from "node:child_process";

/** Binary-safe host git; nonzero exits are data, launch errors and timeouts reject. */
export function runGit(
  args: readonly string[],
  options: {
    cwd: string;
    env?: Record<string, string>;
    timeoutMs?: number;
    maxBytes?: number;
    input?: string;
  },
): Promise<{ code: number; stdout: Buffer; stderr: string }> {
  return new Promise((resolve, reject) => {
    const child = execFile(
      "git",
      [...args],
      {
        cwd: options.cwd,
        env: {
          ...process.env,
          ...options.env,
          GIT_TERMINAL_PROMPT: "0",
          GIT_OPTIONAL_LOCKS: "0",
          LC_ALL: "C",
        },
        encoding: "buffer",
        timeout: options.timeoutMs ?? 30_000,
        maxBuffer: options.maxBytes ?? 64 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        if (error && (typeof error.code !== "number" || error.killed)) {
          reject(error);
          return;
        }
        resolve({
          code: typeof error?.code === "number" ? error.code : 0,
          stdout,
          stderr: stderr.toString(),
        });
      },
    );
    child.stdin?.on("error", () => {});
    child.stdin?.end(options.input);
  });
}
