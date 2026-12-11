import { defineFacet, requireOwner, ownerMethods } from "@alex/app/v1";
import {
  Extensions,
  InputGates,
  InputExpansions,
  harnessOf,
  workerOf,
} from "@alex/app/v1/worker";
import { createFileSearch } from "@alex/app/v1/node";
import { createResourceLoader } from "./loader.ts";
import { createAlexCore } from "./prompt.ts";
import { WorkerResources, ConversationResources } from "./contract.ts";
export default defineFacet((host) => {
  host.serve(WorkerResources, (_, self) => {
    const worker = workerOf(self),
      harness = harnessOf(self);
    /** The cwd whose project resources apply: `null` for a scratch conversation. */
    const resourceCwd = () => {
      const { meta } = worker().init;
      return meta.scratch ? null : meta.cwd;
    };
    const resources = self.open(
      async () => {
        const loader = createResourceLoader({ alexHome: worker().init.home });
        loader.load(resourceCwd());
        return loader;
      },
      () => {},
    );
    // The harness's environments: file search runs where the conversation's tools run.
    const search = self.open(
      async () =>
        createFileSearch({
          createEnv: (cwd) => harness().environments.createEnv(cwd),
        }),
      (files) => files.close(),
    );
    self.contribute(InputGates, {
      resources: async () => {
        resources.value.load(resourceCwd());
      },
    });
    self.contribute(InputExpansions, {
      resources: (text) => resources.value.expand(resourceCwd(), text) ?? text,
    });
    self.contribute(Extensions, {
      "alex.core": createAlexCore({ load: (cwd) => resources.value.load(cwd) }),
    });
    return {
      list: async () => resources.value.describe(resourceCwd()),
      files: async ({ query }, ctx) =>
        search.value.search(worker().init.meta.cwd, query, ctx),
    };
  });
  host.serve(ConversationResources, (_, principal, self) => {
    requireOwner(principal);
    const data = self.get(WorkerResources, {});
    return ownerMethods(data, ["list", "files"]);
  });
});
