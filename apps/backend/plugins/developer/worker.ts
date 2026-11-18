import { isAbsolute, relative, sep } from "node:path";
import type { Extension } from "@earendil-works/pi-durable";
import { defineFacet, expectVariant, local } from "@alex/app/v1";
import { Extensions, WorkerProcess } from "@alex/app/v1/worker";
import { Developer } from "./contract.ts";
import { createDeveloperExtension } from "./tool.ts";

const DeveloperTools = local("alex.developer-tools", {
  version: 1,
  params: {},
  members: {},
});

/** Whether `path` is `parent` or inside it. */
function inside(parent: string, path: string) {
  const rest = relative(parent, path);
  return rest !== ".." && !rest.startsWith(`..${sep}`) && !isAbsolute(rest);
}

/** Only a conversation working on Alex's own checkout gets the self-update tool and its prompt section. */
export default defineFacet((host) =>
  host.serve(DeveloperTools, (_, self) => {
    const parts = self.registry(WorkerProcess);
    const extensions = self.writable<Readonly<Record<string, Extension>>>({});
    self.contribute(Extensions, extensions);
    // A conversation's folder never changes, so this is decided once, when the worker's parts are known.
    self.open(
      async () => {
        const worker = parts.value;
        if (!worker || !inside(worker.init.checkout, worker.init.meta.cwd))
          return;
        extensions.set({
          "alex.developer": createDeveloperExtension((context) =>
            worker.root(
              async (ctx) =>
                expectVariant(await ctx.get(Developer, {}), "worker").apply(
                  {},
                  ctx,
                ),
              context,
            ),
          ),
        });
      },
      () => {},
    );
    return {};
  }),
);
