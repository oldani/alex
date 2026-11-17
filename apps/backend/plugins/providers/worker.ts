import { defineFacet, local, inVariant } from "@alex/app/v1";
import { join } from "@alex/app/v1/node";
import { HarnessConfig, workerOf } from "@alex/app/v1/worker";
import { Settings, defaults } from "../settings/contract.ts";
import { createProviderService } from "./service.ts";
const WorkerProviders = local("alex.worker-providers", {
  version: 1,
  params: {},
  members: {},
});
export default defineFacet((host) => {
  host.serve(WorkerProviders, (_, self) => {
    const worker = workerOf(self),
      settings = self.get(Settings, {});
    const service = self.open(
      async () => {
        const service = createProviderService({
          path: join(worker().init.home, "auth.json"),
          catalogPath: join(worker().init.home, "model-catalog.json"),
        });
        await service.start();
        return service;
      },
      (s) => s.close(),
    );
    const values = () =>
      inVariant(settings, "worker")?.values.value ?? defaults;
    self.contribute(HarnessConfig, {
      models: () => service.value.models,
      settings: () => ({
        retry: values().retry,
        toolExecution: values().toolExecution,
        steeringMode: values().steeringMode,
        followUpMode: values().followUpMode,
        compaction: { enabled: values().compaction },
      }),
    });
    return {};
  });
});
