import { chmod } from "node:fs/promises";
import { join } from "node:path";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import {
  Harness,
  createRegistry,
  type HarnessOptions,
} from "@earendil-works/pi-durable";
import { NodeExecutionEnv } from "@earendil-works/pi-durable/env/node";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import type { Models } from "@earendil-works/pi-ai";
import { buildConversationIndex } from "./conversation-index.js";
import { HttpError } from "../http/errors.js";

type Options = {
  home: string;
  models: Models;
  registry?: HarnessOptions["registry"];
  settings?: HarnessOptions["settings"];
  onReport: NonNullable<HarnessOptions["onReport"]>;
};
export async function openAgent(options: Options) {
  let current:
    | {
        harness: Harness;
        index: Awaited<ReturnType<typeof buildConversationIndex>>;
      }
    | undefined;
  let failure: unknown;
  let closing = false;
  let retried = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let reopening: Promise<void> | undefined;
  const failedListeners = new Set<(message: string) => void>();
  async function open() {
    const path = join(options.home, "durable.sqlite");
    const storage = await openNodeSqliteStorage(path);
    let harness: Harness;
    try {
      await chmod(path, 0o600);
      harness = await Harness.open(
        storage,
        {
          models: options.models,
          registry: options.registry ?? createRegistry(),
          settings: options.settings ?? {},
          identity: { attribution: null }, // No public repository URL yet; do not attribute Alex to pi.
          env: ({ cwd }) => new NodeExecutionEnv({ cwd: cwd ?? options.home }),
          onReport: options.onReport,
        },
        BACKGROUND_CONTEXT,
      );
    } catch (error) {
      await storage.close(BACKGROUND_CONTEXT);
      throw error;
    }
    try {
      const index = await buildConversationIndex(harness);
      current = { harness, index };
      failure = undefined;
      harness.resume();
      void harness.closed.then((end) => {
        index.close();
        if (end.kind !== "failed" || closing) return;
        failure = end.error;
        current = undefined;
        const message = errorMessage(end.error);
        for (const listener of failedListeners) listener(message);
        if (!retried) {
          retried = true;
          timer = setTimeout(() => {
            timer = undefined;
            reopening = open().catch((error) => {
              failure = error;
              options.onReport({ kind: "storage_failed", error });
            });
          }, 1000);
        }
      });
    } catch (error) {
      await harness.close(BACKGROUND_CONTEXT);
      throw error;
    }
  }
  await open();
  return {
    get() {
      if (!current)
        throw new HttpError(
          500,
          "internal",
          "Agent storage failed: " + errorMessage(failure),
        );
      return current;
    },
    onFailed(listener: (message: string) => void) {
      failedListeners.add(listener);
      return () => {
        failedListeners.delete(listener);
      };
    },
    async close() {
      closing = true;
      if (timer) clearTimeout(timer);
      await reopening;
      current?.index.close();
      await current?.harness.close(BACKGROUND_CONTEXT);
      failedListeners.clear();
    },
  };
}
function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
export type Agent = Awaited<ReturnType<typeof openAgent>>;
