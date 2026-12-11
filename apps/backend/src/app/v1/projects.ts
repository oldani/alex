import { local, method, str } from "@earendil-works/chord";
import type { ProjectId } from "#src/hosts/identities.ts";
import {
  arr,
  bool,
  int,
  nullable,
  num,
  obj,
  oneOf,
  opt,
  type Static,
} from "@earendil-works/pi-schema";

// The server's projects: the `projects` plugin serves `ProjectData`, and other server plugins read it.
const project = obj({
  id: str<ProjectId>(),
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
const listing = obj({
  path: str(),
  displayPath: str(),
  parent: nullable(str()),
  home: str(),
  entries: arr(directoryEntry),
  truncated: bool(),
});

export type Project = Static<typeof project>;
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
const fileSuggestion = obj({
  kind: oneOf(["file", "directory"]),
  path: str(),
  /** UTF-16 offsets into `path` of the characters the query matched, ascending, for highlighting. */
  marks: opt(arr(int({ minimum: 0 }))),
});
/** `complete`: the folder's walk is over; until then, asking again finds more. */
export const fileSearch = obj({
  items: arr(fileSuggestion),
  truncated: bool(),
  complete: bool(),
});
export type FileSuggestion = Static<typeof fileSuggestion>;
export type FileSearchResult = Static<typeof fileSearch>;
const id = str<ProjectId>({ min: 1 });
const name = str({ min: 1, max: 160, pattern: "\\S" });
/** The projects list, as `ProjectData` and the `alex.projects` contract hold it. */
export const projectList = arr(project);
/** The methods `ProjectData` and the `alex.projects` contract share. */
export const projectMethods = {
  add: method(obj({ path: str({ min: 1 }), name: opt(name) }), project),
  rename: method(obj({ id, name }), project),
  remove: method(obj({ id })),
  touch: method(obj({ id })),
  branches: method(obj({ id }), branches),
  directories: method(obj({ path: opt(str()) }), listing),
  files: method(obj({ id: opt(str<ProjectId>()), query: str() }), fileSearch),
};
export const ProjectData = local("alex.project-data", {
  // 3: file search results carry `marks` and `complete`.
  version: 3,
  params: {},
  members: { projects: projectList, ...projectMethods },
});
