// Adapted from pi/apps/p2/src/hosts/worker.ts (MIT).
import { join } from "node:path";
import { filesFacet } from "@earendil-works/chord/app/files";
import { nodeCompression } from "@earendil-works/chord/compression";
import { workerMain } from "@earendil-works/chord/workers/child";
import { createHost, until } from "./app/v1/index.ts";
import {
  HarnessHost,
  HarnessNative,
  type WorkerInit,
} from "./app/v1/worker.ts";
import { Liveness } from "./harness/liveness.ts";
import { workerCore } from "./harness/core.ts";
import { conversationDirectory, openHostStore } from "./hosts/store.ts";
import { WORKER_PACKAGES } from "./hosts/host-packages.ts";
let workerHome = "\0";
workerMain(
  async ({ address, start, parent, plugins, onClose }, ctx) => {
    const init = start as unknown as WorkerInit;
    workerHome = init.home;
    const dir = conversationDirectory(init.home, init.conversation);
    const store = await openHostStore(dir, ctx);
    onClose((c) => store.close(c));
    const host = createHost({
      address,
      principal: {
        kind: "worker",
        conversation: init.conversation,
        generation: init.generation,
      },
      store,
      compression: nodeCompression,
      onError: (error) => console.error("worker", error),
    });
    const liveness = new Liveness();
    onClose(async (c) => {
      liveness.stop();
      await host.close(c);
    });
    host.connect(parent, { principal: { kind: "server" }, trusted: true }, ctx);
    await plugins.load(
      host,
      {
        kind: "worker",
        core: [
          {
            name: "@alex/core",
            facet: workerCore(init, liveness, store, (fn, c) =>
              host.root(fn, c),
            ),
          },
          { name: "chord.app.files", facet: filesFacet(join(dir, "files")) },
        ],
      },
      ctx,
    );
    const hold = host.hold(HarnessHost, {}, ctx);
    try {
      const state = await until(
        hold.state,
        (state) =>
          state.kind === "live" ||
          state.kind === "failed" ||
          state.kind === "ended",
        ctx,
      );
      if (state.kind === "failed") throw state.cause.error;
      if (state.kind === "ended") throw state.error;
    } finally {
      hold.release();
    }
    (await host.registry(HarnessNative, ctx)).value?.durable.resume();
    return { busy: liveness };
  },
  {
    hostPackages: WORKER_PACKAGES,
    redact: (error) => ({
      message:
        error instanceof Error
          ? error.message
              .replaceAll(workerHome, "<ALEX_HOME>")
              .replaceAll(process.env.HOME ?? "\0", "~")
          : "Worker failed",
    }),
    onError: (error) => console.error("worker", error),
  },
);
