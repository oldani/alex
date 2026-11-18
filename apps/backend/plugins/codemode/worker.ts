// Adapted from pi/apps/p2/plugins/codemode/worker.ts (MIT).
import { defineFacet, local } from "@alex/app/v1";
import {
  CodemodeNamespaces,
  Extensions,
  harnessOf,
  workerOf,
} from "@alex/app/v1/worker";
import { CodemodeSandbox } from "@earendil-works/pi-codemode";
import { createCodemodeExtension } from "@earendil-works/pi-durable/codemode";
import { RunningCalls } from "./calls.ts";
const Code = local("alex.codemode", { version: 1, params: {}, members: {} });
export default defineFacet((host) =>
  host.serve(Code, (_, self) => {
    const harness = harnessOf(self),
      worker = workerOf(self);
    // Natives close in reverse order: running calls first, then the sandbox. Only a removal (the object ends)
    // cancels running calls; after a worker stop Durable replays them in the next worker, and a reload drains
    // them: the old sandbox closes once its scripts finished, the new one opens at once.
    const calls = new RunningCalls();
    const sandbox = self.open(
      async () => new CodemodeSandbox({ memoryLimitBytes: 256 * 1024 * 1024 }),
      (sandbox, reason) => {
        if (reason.kind === "reload")
          void calls.idle().then(() => sandbox.close());
        else return sandbox.close();
      },
    );
    self.open(
      async () => calls,
      async (running, reason, context) => {
        if (reason.kind === "end" && !worker().liveness.stopping)
          await running.cancel(harness().durable, context);
      },
    );
    const namespaces = self.registry(CodemodeNamespaces);
    // The tool reads the sandbox when a script starts: a running script keeps the sandbox it started on. Namespaces
    // are read at each prompt and script, so a plugin's group comes and goes with it.
    const extension = createCodemodeExtension({
      get sandbox() {
        return sandbox.value;
      },
      get namespaces() {
        return [...namespaces.value.values()];
      },
    });
    self.contribute(Extensions, {
      codemode: {
        ...extension,
        tools: (extension.tools ?? []).map((tool) => ({
          ...tool,
          execute: (...args: Parameters<typeof tool.execute>) =>
            calls.track(args[1], () => tool.execute(...args)),
        })),
      },
    });
    return {};
  }),
);
