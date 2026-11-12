import { defineFacet, local } from "@alex/app/v1";
import {
  Extensions,
  InputGates,
  InputExpansions,
  workerOf,
} from "@alex/app/v1/worker";
import { createResourceLoader } from "./loader.ts";
import { createAlexCore } from "./prompt.ts";
const WorkerResources = local("alex.worker-resources", {
  version: 1,
  params: {},
  members: {},
});
export default defineFacet((host) =>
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
    return {};
  }),
);
