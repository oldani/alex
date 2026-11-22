import { defineFacet, domainError, requireOwner } from "@alex/app/v1";
import { isFolder, NodeExecutionEnv } from "@alex/app/v1/node";
import { ProjectData } from "@alex/app/v1/server";
import { ProjectFiles, ProjectFolder } from "./contract.ts";
import { folderView, serveFolder } from "./folder.ts";
import { watchFolder } from "./watch-folder.ts";

export default defineFacet((host) => {
  host.serve(ProjectFolder, ({ project }, self) => {
    const projects = self.get(ProjectData, {});
    return serveFolder(self, async () => {
      const row = projects.projects.value.find((row) => row.id === project);
      if (!row) throw domainError("project_not_found", "Project not found");
      if (!(await isFolder(row.path)))
        throw domainError("not_a_folder", "Project folder not found");
      const folder = watchFolder(
        row.path,
        (cwd) => new NodeExecutionEnv({ cwd }),
      );
      // A preview's first state is the folder's, not an empty placeholder.
      await folder.refresh();
      return folder;
    }).members;
  });
  host.serve(ProjectFiles, ({ project, watch }, principal, self) => {
    requireOwner(principal);
    return folderView(self, self.get(ProjectFolder, { project }), watch);
  });
});
