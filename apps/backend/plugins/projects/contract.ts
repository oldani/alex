import {
  obj,
  projectList,
  projectMethods,
  remote,
  serverHost,
  str,
} from "@alex/app/v1";

export const ProjectExistsDetails = obj({ projectId: str() });
export const Projects = remote("alex.projects", {
  // 3: a new base (ticks replaced variants; older versions are refused, their pages reload).
  version: 3,
  params: {},
  hostAddress: serverHost,
  state: { projects: projectList },
  methods: projectMethods,
});
