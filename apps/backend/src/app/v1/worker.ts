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
  type ChatMeta,
  type Self,
  type Ctx,
} from "./index.ts";
import type { Liveness } from "#src/harness/liveness.ts";
import type { Environments } from "#src/harness/environments.ts";
export { createFileSearch } from "#plugins/projects/files.ts";
export { ContextTally } from "#src/harness/conversation-stats.ts";
export {
  ConversationDoc,
  type ConversationMeta,
} from "#src/harness/conversation-doc.ts";
export {
  BranchesDoc,
  branchesOf,
  currentConversation,
  conversationMeta,
  metaDraft,
  observeMeta,
  isOriginalBranch,
  type BranchesState,
} from "#src/harness/branches-doc.ts";
export const InputExpansions = keyedRegistry<(text: string) => string>(
  "alex.input-expansions",
);
/** The server's start data: the catalog row's metadata, written to a new store's conversation document. */
export type WorkerInit = {
  home: string;
  conversation: string;
  generation: number;
  meta: ChatMeta;
  /** The Alex checkout the server runs from: conversations working in it get the self-update tools. */
  checkout: string;
};
export const Extensions = keyedRegistry<Extension>("alex.extensions");
/** Model access and harness settings, read at each use. The providers plugin contributes the one value. */
export type ModelConfig = {
  models: () => Models;
  settings: () => HarnessSettings;
};
export const HarnessConfig = defineRegistry<
  ModelConfig,
  ModelConfig | undefined
>("alex.harness-config", { version: 1 });
/**
 * Admits input (a send or a continue) before it commits: throwing refuses it. A gate may return a release, which runs
 * once the input committed and the worker reported its status, or once admitting failed.
 */
export type InputGate = (ctx: Ctx) => Promise<void | (() => Promise<void>)>;
export const InputGates = keyedRegistry<InputGate>("alex.input-gates");
export const HarnessHost = local("alex.harness-host", {
  version: 1,
  params: {},
  members: {},
});
/** The open harness and the execution environments it runs tools in. */
export type HarnessParts = {
  readonly durable: Harness;
  readonly environments: Environments;
};
export const HarnessNative = defineRegistry<
  HarnessParts,
  HarnessParts | undefined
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
