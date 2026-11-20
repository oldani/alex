// Adapted from pi/apps/p2/src/runtime/locked-file.ts (MIT).
import { randomUUID } from "node:crypto";
import {
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import type { AuthOperationOptions } from "@earendil-works/pi-ai";
import lockfile from "proper-lockfile";

type LockResult<T> = { result: T; next?: string };
const STALE_MS = 5_000;
const WRITE_WAIT_MS = 30_000;

function errorCode(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error
    ? error.code
    : undefined;
}

export class LockedFile {
  private readonly authPath: string;
  private readonly pending = new Set<Promise<unknown>>();
  private closed = false;
  constructor(path: string) {
    this.authPath = resolve(path);
  }
  read(): string | undefined {
    if (this.closed) throw new Error("Credential file is closed");
    return this.readCurrent();
  }

  private readCurrent(): string | undefined {
    try {
      return readFileSync(this.authPath, "utf-8");
    } catch (error) {
      if (errorCode(error) !== "ENOENT") throw error;
    }
  }
  private async acquireLockAsync(
    signal: AbortSignal | undefined,
    onCompromised: (error: Error) => void,
  ): Promise<() => Promise<void>> {
    const maxDelayMs = 2_000;
    const deadline = Date.now() + WRITE_WAIT_MS;
    let retry = 0;
    while (true) {
      signal?.throwIfAborted();
      let release: (() => Promise<void>) | undefined;
      try {
        release = await lockfile.lock(this.authPath, {
          realpath: false,
          retries: 0,
          stale: STALE_MS,
          onCompromised,
        });
      } catch (error) {
        signal?.throwIfAborted();
        const remainingMs = deadline - Date.now();
        if (errorCode(error) !== "ELOCKED" || remainingMs <= 0) throw error;
        const baseDelayMs = Math.min(10 * 2 ** retry, maxDelayMs / 2);
        retry++;
        const delayMs = Math.min(
          Math.round(baseDelayMs * (1 + Math.random())),
          remainingMs,
        );
        if (signal) await sleep(delayMs, undefined, { signal });
        else await sleep(delayMs);
        continue;
      }
      if (signal?.aborted) {
        await release();
        signal.throwIfAborted();
      }
      return release;
    }
  }

  withLockAsync<T>(
    fn: (current: string | undefined) => Promise<LockResult<T>>,
    options?: AuthOperationOptions,
  ): Promise<T> {
    if (this.closed)
      return Promise.reject(new Error("Credential file is closed"));
    const operation = this.runWithLock(fn, options);
    this.pending.add(operation);
    void operation
      .finally(() => this.pending.delete(operation))
      .catch(() => {});
    return operation;
  }

  async close(): Promise<void> {
    this.closed = true;
    // Auth callers may stop waiting on cancellation before lock acquisition
    // finishes. Drain the underlying operations, not just their caller waits.
    await Promise.allSettled([...this.pending]);
  }

  private async runWithLock<T>(
    fn: (current: string | undefined) => Promise<LockResult<T>>,
    options?: AuthOperationOptions,
  ): Promise<T> {
    options?.signal?.throwIfAborted();
    const dir = dirname(this.authPath);
    mkdirSync(dir, { recursive: true, mode: 0o700 });

    let release: (() => Promise<void>) | undefined;
    let lockCompromised = false;
    let lockCompromisedError: Error | undefined;
    const throwIfCompromised = () => {
      if (lockCompromised) {
        throw (
          lockCompromisedError ?? new Error("Auth storage lock was compromised")
        );
      }
    };

    try {
      release = await this.acquireLockAsync(options?.signal, (error) => {
        lockCompromised = true;
        lockCompromisedError = error;
      });

      throwIfCompromised();
      options?.signal?.throwIfAborted();
      const prefix = `${basename(this.authPath)}.`;
      for (const name of readdirSync(dir)) {
        if (name.startsWith(prefix) && name.endsWith(".tmp"))
          rmSync(join(dir, name), { force: true });
      }
      const { result, next } = await fn(this.readCurrent());
      throwIfCompromised();
      options?.signal?.throwIfAborted();
      if (next !== undefined) {
        const temp = join(dir, `${prefix}${process.pid}.${randomUUID()}.tmp`);
        try {
          writeFileSync(temp, next, { mode: 0o600, flag: "wx" });
          renameSync(temp, this.authPath);
        } finally {
          rmSync(temp, { force: true });
        }
      }
      throwIfCompromised();
      return result;
    } finally {
      if (release) {
        try {
          await release();
        } catch {
          // Ignore unlock errors when lock is compromised.
        }
      }
    }
  }
}
