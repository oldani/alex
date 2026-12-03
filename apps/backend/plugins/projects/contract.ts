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
const directoryEntry = obj({
  name: str(),
  path: str(),
  hidden: bool(),
  isGitRoot: bool(),
});
export const listing = obj({
  path: str(),
  displayPath: str(),
  parent: nullable(str()),
  home: str(),
  entries: arr(directoryEntry),
  truncated: bool(),
});

export type Project = Static<typeof project>;
export const ProjectExistsDetails = obj({ projectId: str() });
export type DirectoryListing = Static<typeof listing>;
export type DirectoryEntry = Static<typeof directoryEntry>;
const branches = obj({
  /** The git branch the project's checkout is on; `null`: a detached HEAD. */
  current: nullable(str()),
  local: arr(str()),
  /** Without `refs/remotes/`, such as `origin/main`. */
  remote: arr(str()),
  /** Local git branches another worktree has checked out: the project's checkout can't switch to them. */
  elsewhere: arr(str()),
});
export type ProjectBranches = Static<typeof branches>;
const fileSuggestion = obj({ kind: oneOf(["file", "directory"]), path: str() });
const fileSearch = obj({ items: arr(fileSuggestion), truncated: bool() });
export type FileSuggestion = Static<typeof fileSuggestion>;
export type FileSearchResult = Static<typeof fileSearch>;
const id = str({ min: 1 });
const name = str({ min: 1, max: 160, pattern: "\\S" });
const projects = arr(project);
const methods = {
  add: method(obj({ path: str({ min: 1 }), name: opt(name) }), project),
  rename: method(obj({ id, name }), project),
  remove: method(obj({ id })),
  touch: method(obj({ id })),
  branches: method(obj({ id }), branches),
  directories: method(obj({ path: opt(str()) }), listing),
  files: method(obj({ id: opt(str()), query: str() }), fileSearch),
};
export const ProjectData = local("alex.project-data", {
  version: 2,
  params: {},
  members: { projects, ...methods },
});
export const Projects = remote("alex.projects", {
  // 3: a new base (ticks replaced variants; older versions are refused, their pages reload).
  version: 3,
  params: {},
  hostAddress: serverHost,
  state: { projects },
  methods,
});
