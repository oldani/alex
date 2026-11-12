import { defineFacet, requireOwner, PluginError } from "@alex/app/v1";
import { ServerInfo } from "@alex/app/v1/server";
import { createResourceLoader } from "./loader.ts";
import { ProjectData } from "../projects/contract.ts";
import { ResourceData, Resources } from "./contract.ts";

export default defineFacet((host) => {
  host.serve(ResourceData, (_, self) => {
    const info = self.get(ServerInfo, {});
    const projects = self.get(ProjectData, {});
    const loader = self.open(
      async () => createResourceLoader({ alexHome: info.home.value }),
      () => {},
    );
    return {
      list: async ({ projectId }) => {
        const project = projectId
          ? projects.projects.value.find((p) => p.id === projectId)
          : undefined;
        if (projectId && !project)
          throw new PluginError("project_not_found", "Project not found");
        return loader.value.describe(project?.path ?? null);
      },
    };
  });
  host.serve(Resources, (_, principal, self) => {
    requireOwner(principal);
    const data = self.get(ResourceData, {});
    return {
      variant: "owner",
      members: {
        list: (args, ctx) => {
          requireOwner(ctx.principal);
          return data.list(args, ctx);
        },
      },
    };
  });
});
