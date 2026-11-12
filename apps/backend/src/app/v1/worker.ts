import type { Models } from "@earendil-works/pi-ai";
import type {
  Extension,
  Harness,
  HarnessSettings,
} from "@earendil-works/pi-durable";
import type { Context } from "@earendil-works/chord/context";
import {
  defineRegistry,
  local,
  keyedRegistry,
  type Self,
  type Ctx,
} from "./index.ts";
import type { Liveness } from "../../harness/liveness.ts";
export { createFileSearch } from "../../../plugins/projects/files.ts";
export { createEnvironments } from "../../harness/environments.ts";
export { ContextTally } from "../../harness/conversation-stats.ts";
export { ConversationDoc, textOf } from "../../harness/conversation-doc.ts";
export const InputExpansions = keyedRegistry<(text: string) => string>(
  "alex.input-expansions",
);
export type WorkerInit = {
  meta?: import("../../../plugins/chat/contract.ts").ChatMeta;
  home: string;
  conversation: string;
  generation: number;
  cwd: string;
  scratch: boolean;
  model: { provider: string; modelId: string };
  thinking: import("@earendil-works/pi-ai/providers/model-schema").ModelThinkingLevel;
};
export const Extensions = keyedRegistry<Extension>("alex.extensions");
export const HarnessConfig = keyedRegistry<{
  models: () => Models;
  settings: () => HarnessSettings;
}>("alex.harness-config");
export const InputGates =
  keyedRegistry<(ctx: Ctx) => Promise<void>>("alex.input-gates");
export const HarnessHost = local("alex.harness-host", {
  version: 1,
  params: {},
  members: {},
});
export const HarnessNative = defineRegistry<
  { readonly durable: Harness },
  { readonly durable: Harness } | undefined
>("alex.harness", { version: 1 });
export type WorkerParts = {
  init: WorkerInit;
  liveness: Liveness;
  root: <T>(fn: (ctx: Ctx) => Promise<T>, context: Context) => Promise<T>;
};
export const WorkerProcess = defineRegistry<
  WorkerParts,
  WorkerParts | undefined
>("alex.worker-process", { version: 1 });
export function harnessOf(self: Self) {
  self.get(HarnessHost, {});
  const native = self.registry(HarnessNative);
  return () => {
    const value = native.value;
    if (!value) throw new Error("Harness is not open");
    return value;
  };
}
export function workerOf(self: Self) {
  const native = self.registry(WorkerProcess);
  return () => {
    const value = native.value;
    if (!value) throw new Error("Worker is not open");
    return value;
  };
}
