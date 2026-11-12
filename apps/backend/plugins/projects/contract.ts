import {
  arr,
  bool,
  nullable,
  num,
  obj,
  oneOf,
  opt,
  str,
  remote,
  local,
  method,
  serverHost,
  type Static,
} from "@alex/app/v1";
export const project = obj({
  id: str(),
  name: str(),
  path: str(),
  displayPath: str(),
  kind: oneOf(["git", "folder"]),
  missing: bool(),
  lastUsedAt: nullable(num()),
});
export const listing = obj({
  path: str(),
  displayPath: str(),
  parent: nullable(str()),
  home: str(),
  entries: arr(
    obj({ name: str(), path: str(), hidden: bool(), isGitRoot: bool() }),
  ),
  truncated: bool(),
});
export const git = obj({
  branch: nullable(str()),
  head: str(),
  dirty: bool(),
  ahead: opt(num()),
  behind: opt(num()),
});

export type Project = Static<typeof project>;
export const ProjectExistsDetails = obj({ projectId: str() });
export type DirectoryListing = Static<typeof listing>;
export type GitStatus = Static<typeof git>;
const id = str({ min: 1 });
const name = str({ min: 1, max: 160, pattern: "\\S" });
export const projectMembers = {
  projects: arr(project),
  add: method(obj({ path: str({ min: 1 }), name: opt(name) }), project),
  rename: method(obj({ id, name }), project),
  remove: method(obj({ id })),
  touch: method(obj({ id })),
  git: method(obj({ id }), git),
  branches: method(
    obj({ id }),
    obj({ current: nullable(str()), local: arr(str()), remote: arr(str()) }),
  ),
  directories: method(obj({ path: opt(str()) }), listing),
  files: method(
    obj({ id: opt(str()), query: str() }),
    obj({
      items: arr(obj({ kind: oneOf(["file", "directory"]), path: str() })),
      truncated: bool(),
    }),
  ),
};
export const ProjectData = local("alex.project-data", {
  version: 1,
  params: {},
  members: projectMembers,
});
export const Projects = remote("alex.projects", {
  version: 1,
  params: {},
  hostAddress: serverHost,
  variants: {
    owner: {
      state: { projects: projectMembers.projects },
      methods: {
        add: projectMembers.add,
        rename: projectMembers.rename,
        remove: projectMembers.remove,
        touch: projectMembers.touch,
        git: projectMembers.git,
        branches: projectMembers.branches,
        directories: projectMembers.directories,
        files: projectMembers.files,
      },
    },
  },
});
