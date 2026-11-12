// Adapted from pi/apps/p2/src/runtime/worker.ts (MIT).
import type { Store } from "@earendil-works/chord";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { Harness } from "@earendil-works/pi-durable";
import { StoreStorage } from "@earendil-works/pi-durable/storage/store";
import { defineFacet, serveKeyed } from "../app/v1/index.ts";
import {
  Extensions,
  HarnessConfig,
  InputGates,
  InputExpansions,
  HarnessHost,
  HarnessNative,
  WorkerProcess,
  type WorkerInit,
  type WorkerParts,
} from "../app/v1/worker.ts";
import { ConversationDoc } from "./conversation-doc.ts";
import { durableRegistry } from "./registry.ts";
import { createEnvironments } from "./environments.ts";
import type { Liveness } from "./liveness.ts";
export function workerCore(
  init: WorkerInit,
  liveness: Liveness,
  store: Store,
  root: WorkerParts["root"],
) {
  return defineFacet((host, facet) => {
    serveKeyed(host, Extensions);
    serveKeyed(host, HarnessConfig);
    serveKeyed(host, InputGates);
    serveKeyed(host, InputExpansions);
    host.serve(WorkerProcess, { compose: (table) => table[0]?.value });
    facet.contribute(WorkerProcess, { init, liveness, root });
    host.serve(HarnessNative, { compose: (table) => table[0]?.value });
    host.serve(HarnessHost, (_, self) => {
      const config = self.registry(HarnessConfig);
      const extensions = self.registry(Extensions);
      const environments = self.open(
        async () => createEnvironments(console.error),
        (env) => env.close(),
      );
      const durable = self.open(
        async (ctx) => {
          const configured = () => {
            const entry = config.value.get("default");
            if (!entry) throw new Error("No model configuration installed");
            return entry;
          };
          const harness = await Harness.open(
            await StoreStorage.open(store, "alex.durable", ctx),
            {
              models: () => configured().models(),
              settings: () => configured().settings(),
              registry: durableRegistry(extensions, ctx),
              identity: { attribution: null },
              env: ({ cwd }) => environments.value.createEnv(cwd ?? init.cwd),
              onReport: (report) => console.error("durable", report),
            },
            ctx,
          );
          try {
            await harness.root(ctx, {
              init: async (tx, id) => {
                Object.assign(
                  await tx.doc(ConversationDoc, id),
                  init.meta ?? {
                    cwd: init.cwd,
                    model: init.model,
                    thinking: init.thinking,
                    scratch: init.scratch,
                  },
                );
              },
              agent: {
                cwd: init.cwd,
                model: init.model,
                thinkingLevel: init.thinking,
              },
            });
            return harness;
          } catch (error) {
            await harness.close(BACKGROUND_CONTEXT);
            throw error;
          }
        },
        (harness, _reason, ctx) => harness.close(ctx),
      );
      self.contribute(HarnessNative, {
        get durable() {
          return durable.value;
        },
      });
      const graph = self.follow((observer, ctx) =>
        durable.value.observeTaskGraph(observer, ctx),
      );
      self.on(graph, (value) => {
        liveness.set("durableTasks", Object.keys(value.value.tasks).length);
      });
      return {};
    });
  });
}
