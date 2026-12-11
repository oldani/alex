import {
  obj,
  projectList,
  projectMethods,
  remote,
  serverHost,
  str,
  type ProjectId,
} from "@alex/app/v1";

export const ProjectExistsDetails = obj({ projectId: str<ProjectId>() });
export const Projects = remote("alex.projects", {
  // 3: a new base (ticks replaced variants; older versions are refused, their pages reload).
  // 4: file search results carry `marks` and `complete`.
  version: 4,
  params: {},
  hostAddress: serverHost,
  state: { projects: projectList },
  methods: projectMethods,
});
