import {
  defineFacet,
  domainError,
  followNative,
  ownerMethods,
  requireOwner,
} from "@alex/app/v1";
import {
  isFolder,
  NodeExecutionEnv,
  withoutAbortSignal,
} from "@alex/app/v1/node";
import { ProjectData } from "@alex/app/v1/server";
import { ProjectFiles } from "./contract.ts";
import { folderMethods } from "./folder.ts";
import { watchFolder } from "./watch-folder.ts";

export default defineFacet((host) => {
  host.serve(ProjectFiles, ({ project, watch }, principal, self) => {
    requireOwner(principal);
    const projects = self.get(ProjectData, {});
    function checkout() {
      const row = projects.projects.value.find((row) => row.id === project);
      if (!row) throw domainError("project_not_found", "Project not found");
      return row.path;
    }
    const env = (cwd: string) => new NodeExecutionEnv({ cwd });
    const native = self.open(
      async (ctx) => {
        const cwd = checkout();
        if (!(await isFolder(cwd)))
          throw domainError("not_a_folder", "Project folder not found");
        const folder = watchFolder(cwd, env);
        if (watch) await folder.watch(withoutAbortSignal(ctx));
        else await folder.refresh();
        return folder;
      },
      (folder, _reason, ctx) => folder.close(ctx),
    );
    const state = followNative(
      self,
      (notify) => native.value.subscribe(notify),
      () => native.value.state,
    );
    return {
      variant: "owner",
      members: {
        repo: self.derive([state], ([s]) => s.repo),
        revision: self.derive([state], ([s]) => s.revision),
        changes: self.derive([state], ([s]) => s.changes),
        truncated: self.derive([state], ([s]) => s.truncated),
        ...ownerMethods(folderMethods(checkout, env), [
          "files",
          "read",
          "diff",
          "log",
          "commit",
        ]),
      },
    };
  });
});
