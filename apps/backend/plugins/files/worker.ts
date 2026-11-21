import {
  defineFacet,
  requireOwner,
  ownerMethods,
  followNative,
} from "@alex/app/v1";
import { withoutAbortSignal } from "@alex/app/v1/node";
import { Extensions, workerOf, HarnessNative } from "@alex/app/v1/worker";
import { hook, GenerationTask } from "@earendil-works/pi-durable";
import { FilesData, ConversationFiles } from "./contract.ts";
import { folderMethods } from "./folder.ts";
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
    const native = self.open(
      async () => {
        const cwd = worker().init.meta.cwd;
        const env = (path: string) => harness().environments.createEnv(path);
        return {
          folder: watchFolder(cwd, env),
          methods: folderMethods(() => cwd, env),
        };
      },
      (n, _reason, ctx) => n.folder.close(ctx),
    );
    self.contribute(Extensions, {
      "alex.files": {
        name: "alex.files",
        hooks: [
          hook(GenerationTask, {
            // The changes badge follows the agent's edits without watching the folder.
            afterTools: async () => {
              await native.value.folder.refresh();
            },
          }),
        ],
      },
    });
    self.onLive(() => native.value.folder.refresh());
    const state = followNative(
      self,
      (changed) => native.value.folder.subscribe(changed),
      () => native.value.folder.state,
    );
    return {
      repo: self.derive([state], ([s]) => s.repo),
      revision: self.derive([state], ([s]) => s.revision),
      changes: self.derive([state], ([s]) => s.changes),
      truncated: self.derive([state], ([s]) => s.truncated),
      files: async () => native.value.methods.files(),
      read: async (args) => native.value.methods.read(args),
      diff: async (args) => native.value.methods.diff(args),
      log: async (args) => native.value.methods.log(args),
      commit: async (args) => native.value.methods.commit(args),
      watch: async (_, ctx) => {
        await native.value.folder.watch(withoutAbortSignal(ctx));
        return null;
      },
      unwatch: async (_, ctx) => {
        await native.value.folder.unwatch(ctx);
        return null;
      },
    };
  });
  host.serve(ConversationFiles, ({ watch }, principal, self) => {
    requireOwner(principal);
    const data = self.get(FilesData, {});
    if (watch)
      self.open(
        async (ctx) => {
          await data.watch({}, withoutAbortSignal(ctx));
          return null;
        },
        async (_, _reason, ctx) => {
          await data.unwatch({}, ctx);
        },
      );
    return {
      variant: "owner",
      members: {
        repo: data.repo,
        revision: data.revision,
        changes: data.changes,
        truncated: data.truncated,
        ...ownerMethods(data, ["files", "read", "diff", "log", "commit"]),
      },
    };
  });
});
