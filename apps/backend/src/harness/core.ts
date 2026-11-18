// Adapted from pi/apps/p2/src/runtime/worker.ts (MIT).
import type { Store } from "@earendil-works/chord";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { Harness } from "@earendil-works/pi-durable";
import { StoreStorage } from "@earendil-works/pi-durable/storage/store";
import {
  ConversationWorker,
  defineFacet,
  forbidden,
  serveKeyed,
  until,
} from "#src/app/v1/index.ts";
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
} from "#src/app/v1/worker.ts";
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
    host.serve(HarnessConfig, { compose: (table) => table[0]?.value });
    serveKeyed(host, InputGates);
    serveKeyed(host, InputExpansions);
    host.serve(WorkerProcess, { compose: (table) => table[0]?.value });
    // The server holds it to start this worker; Durable keeps it alive while work remains.
    host.serve(ConversationWorker, (_, principal) => {
      if (principal.kind !== "server") throw forbidden("Server only");
      return { variant: "server", members: {} };
    });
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
          // Plugin load does not wait for the server's `Settings`, which the providers
          // plugin depends on, so its configuration can arrive after load. This wait
          // covers startup only; after a reload, `configured()` checks at each use.
          // Chord's `readyTimeout` bounds it.
          await until(config, (value) => value !== undefined, ctx);
          const configured = () => {
            const value = config.value;
            if (!value) throw new Error("No model configuration installed");
            return value;
          };
          const harness = await Harness.open(
            await StoreStorage.open(store, "alex.durable", ctx),
            {
              models: () => configured().models(),
              settings: () => configured().settings(),
              registry: durableRegistry(extensions, ctx),
              identity: { attribution: null },
              env: ({ cwd }) =>
                environments.value.createEnv(cwd ?? init.meta.cwd),
              onReport: (report) => console.error("durable", report),
            },
            ctx,
          );
          const { meta } = init;
          try {
            await harness.root(ctx, {
              init: async (tx, id) => {
                Object.assign(await tx.doc(ConversationDoc, id), meta);
              },
              agent: {
                cwd: meta.cwd,
                model: meta.model,
                thinkingLevel: meta.thinking,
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
        get environments() {
          return environments.value;
        },
      });
      const graph = self.follow((observer, ctx) =>
        durable.value.observeTaskGraph(observer, ctx),
      );
      self.on(graph, ({ value }) => {
        liveness.set("durableTasks", Object.keys(value.tasks).length);
      });
      return {};
    });
  });
}
