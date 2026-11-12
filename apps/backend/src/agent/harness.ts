import { chmod } from "node:fs/promises";
import { join } from "node:path";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { Harness, type HarnessOptions } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import type { Models } from "@earendil-works/pi-ai";
import { CodemodeSandbox } from "@earendil-works/pi-codemode";
import {
  buildConversationIndex,
  type ConversationIndex,
} from "./conversation-index.js";
import { AgentError } from "./errors.js";
import { createAlexRegistry } from "./registry.js";
export { agentSettings } from "./registry.js";
import type { ExecutionEnv } from "./execution-env.js";
import {
  createResourceLoader,
  type ResourceLoader,
} from "../../plugins/resources/loader.ts";

type Options = {
  home: string;
  models: Models;
  /** Builds the environment for each tool call; the caller owns its lifetime. */
  createEnv: (cwd: string) => ExecutionEnv;
  registry?: HarnessOptions["registry"];
  /** Context files and skills for Alex's prompt; default: loaded from `home`. */
  resources?: ResourceLoader;
  settings?: HarnessOptions["settings"];
  onReport: NonNullable<HarnessOptions["onReport"]>;
  /** Overridable for tests. */
  reopen?: { delayMs: number; windowMs: number };
};

type Open = { kind: "open"; harness: Harness; index: ConversationIndex };
type State =
  | Open
  | {
      kind: "failed";
      error: unknown;
      retry?: ReturnType<typeof setTimeout>;
    }
  | { kind: "closed" };

/** Reopen once after a failure; a failure within `windowMs` of the previous one is not retried, so a broken store never loops. */
const REOPEN = { delayMs: 1000, windowMs: 60_000 };

export async function openAgent(options: Options) {
  let state: State = { kind: "closed" };
  let lastFailureAt = -Infinity;
  let reopening: Promise<void> | undefined;
  const failedListeners = new Set<(message: string) => void>();
  const { delayMs, windowMs } = options.reopen ?? REOPEN;
  // Scripts share one sandbox (each runs in its own worker). Closing it first on shutdown leaves running scripts
  // undecided, so the next start replays them instead of recording an abort.
  const sandbox = new CodemodeSandbox({ memoryLimitBytes: 256 * 1024 * 1024 });

  async function open(): Promise<Open> {
    const path = join(options.home, "durable.sqlite");
    const storage = await openNodeSqliteStorage(path);
    let harness: Harness;
    try {
      await chmod(path, 0o600);
      harness = await Harness.open(
        storage,
        {
          models: options.models,
          registry:
            options.registry ??
            (await createAlexRegistry(
              options.resources ??
                createResourceLoader({ alexHome: options.home }),
              sandbox,
            )),
          settings: options.settings ?? {},
          identity: { attribution: null }, // No public repository URL yet; do not attribute Alex to pi.
          env: ({ cwd }) => options.createEnv(cwd ?? options.home),
          onReport: options.onReport,
        },
        BACKGROUND_CONTEXT,
      );
    } catch (error) {
      await storage.close(BACKGROUND_CONTEXT);
      throw error;
    }
    let index: ConversationIndex;
    try {
      index = await buildConversationIndex(harness);
    } catch (error) {
      await harness.close(BACKGROUND_CONTEXT);
      throw error;
    }
    const opened: Open = { kind: "open", harness, index };
    void harness.closed.then((end) => {
      index.close();
      if (state !== opened || end.kind !== "failed") return;
      fail(end.error);
    });
    harness.resume();
    return opened;
  }

  function fail(error: unknown) {
    const now = Date.now();
    const retry =
      now - lastFailureAt >= windowMs ? setTimeout(reopen, delayMs) : undefined;
    lastFailureAt = now;
    state = { kind: "failed", error, ...(retry ? { retry } : {}) };
    const message = errorMessage(error);
    for (const listener of failedListeners) listener(message);
  }

  function reopen() {
    reopening = open().then(
      (opened) => {
        state = opened;
      },
      (error) => {
        state = { kind: "failed", error };
        options.onReport({ kind: "storage_failed", error });
      },
    );
  }

  try {
    state = await open();
  } catch (error) {
    await sandbox.close();
    throw error;
  }
  return {
    get(): Open {
      if (state.kind === "open") return state;
      throw new AgentError(
        "unavailable",
        state.kind === "failed"
          ? `Agent storage failed: ${errorMessage(state.error)}`
          : "Agent is closed",
      );
    },
    onFailed(listener: (message: string) => void) {
      failedListeners.add(listener);
      return () => {
        failedListeners.delete(listener);
      };
    },
    async close() {
      if (state.kind === "failed" && state.retry) clearTimeout(state.retry);
      await reopening;
      const last = state;
      state = { kind: "closed" };
      failedListeners.clear();
      await sandbox.close();
      if (last.kind === "open") {
        await last.harness.close(BACKGROUND_CONTEXT);
        await last.harness.closed;
      }
    },
  };
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export type Agent = Awaited<ReturnType<typeof openAgent>>;
