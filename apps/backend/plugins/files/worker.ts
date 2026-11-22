import { defineFacet, requireOwner } from "@alex/app/v1";
import { Extensions, workerOf, HarnessNative } from "@alex/app/v1/worker";
import { hook, GenerationTask } from "@earendil-works/pi-durable";
import { FilesData, ConversationFiles } from "./contract.ts";
import { folderView, serveFolder } from "./folder.ts";
import { watchFolder } from "./watch-folder.ts";

export default defineFacet((host) => {
  host.serve(FilesData, (_, self) => {
    const worker = workerOf(self);
    // Do not depend on HarnessHost readiness: that would publish our hooks after a fast first request.
    const harnessNative = self.registry(HarnessNative);
    const harness = () => {
      const value = harnessNative.value;
      if (!value) throw new Error("Harness is not open");
      return value;
    };
    const { folder, members } = serveFolder(self, async () =>
      watchFolder(worker().init.meta.cwd, (cwd) =>
        harness().environments.createEnv(cwd),
      ),
    );
    self.contribute(Extensions, {
      "alex.files": {
        name: "alex.files",
        hooks: [
          hook(GenerationTask, {
            // The changes badge follows the agent's edits without watching the folder.
            afterTools: async () => {
              await folder.value.refresh();
            },
          }),
        ],
      },
    });
    // Refreshed once live, not while opening: the hooks above publish only once this object is live.
    self.onLive(() => folder.value.refresh());
    return members;
  });
  host.serve(ConversationFiles, ({ watch }, principal, self) => {
    requireOwner(principal);
    return folderView(self, self.get(FilesData, {}), watch);
  });
});
