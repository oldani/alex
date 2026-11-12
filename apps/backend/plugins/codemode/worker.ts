// Adapted from pi/apps/p2/plugins/codemode/worker.ts (MIT).
import { defineFacet, local } from "@alex/app/v1";
import { Extensions } from "@alex/app/v1/worker";
import { CodemodeSandbox } from "@earendil-works/pi-codemode";
import { createCodemodeExtension } from "@earendil-works/pi-durable/codemode";
const Code = local("alex.codemode", { version: 1, params: {}, members: {} });
export default defineFacet((host) =>
  host.serve(Code, (_, self) => {
    const calls = new Set<Promise<unknown>>();
    const sandbox = self.open(
      async () => new CodemodeSandbox({ memoryLimitBytes: 256 * 1024 * 1024 }),
      (sandbox, reason) => {
        if (reason.kind !== "reload") return sandbox.close();
        const timer = setTimeout(() => {
          void sandbox.close();
        }, 30_000);
        timer.unref();
        void Promise.allSettled([...calls]).then(() => {
          clearTimeout(timer);
          return sandbox.close();
        });
      },
    );
    const extension = createCodemodeExtension({
      get sandbox() {
        return sandbox.value;
      },
    });
    self.contribute(Extensions, {
      codemode: {
        ...extension,
        tools: (extension.tools ?? []).map((tool) => ({
          ...tool,
          execute: (...args: Parameters<typeof tool.execute>) => {
            const result = Promise.resolve(tool.execute(...args));
            calls.add(result);
            void result.finally(() => calls.delete(result)).catch(() => {});
            return result;
          },
        })),
      },
    });
    return {};
  }),
);
