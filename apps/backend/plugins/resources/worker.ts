import { defineFacet, requireOwner, ownerMethods } from "@alex/app/v1";
import {
  Extensions,
  InputGates,
  InputExpansions,
  workerOf,
  createFileSearch,
  createEnvironments,
} from "@alex/app/v1/worker";
import { createResourceLoader } from "./loader.ts";
import { createAlexCore } from "./prompt.ts";
import { WorkerResources, ConversationResources } from "./contract.ts";
export default defineFacet((host) => {
  host.serve(WorkerResources, (_, self) => {
    const worker = workerOf(self);
    const resources = self.open(
      async () => {
        const init = worker().init;
        const loader = createResourceLoader({ alexHome: init.home });
        loader.load(init.scratch ? null : init.cwd);
        return loader;
      },
      () => {},
    );
    const environments = self.open(
      async () => createEnvironments(console.error),
      (env) => env.close(),
    );
    const search = self.open(
      async () =>
        createFileSearch({
          createEnv: (cwd) => environments.value.createEnv(cwd),
        }),
      () => {},
    );
    self.contribute(InputGates, {
      resources: async () => {
        resources.value.load(worker().init.scratch ? null : worker().init.cwd);
      },
    });
    self.contribute(InputExpansions, {
      resources: (text) =>
        resources.value.expand(
          worker().init.scratch ? null : worker().init.cwd,
          text,
        ) ?? text,
    });
    self.contribute(Extensions, {
      "alex.core": createAlexCore({ load: (cwd) => resources.value.load(cwd) }),
    });
    return {
      list: async () =>
        resources.value.describe(
          worker().init.scratch ? null : worker().init.cwd,
        ),
      files: async ({ query }) => search.value.search(worker().init.cwd, query),
    };
  });
  host.serve(ConversationResources, (_, principal, self) => {
    requireOwner(principal);
    const data = self.get(WorkerResources, {});
    return { variant: "owner", members: ownerMethods(data, ["list", "files"]) };
  });
});
