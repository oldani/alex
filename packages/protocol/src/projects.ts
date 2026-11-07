export type Project = {
  id: string;
  name: string;
  path: string;
  displayPath: string;
  kind: "git" | "folder";
  missing: boolean;
  lastUsedAt: number | null;
};
export type GitStatus = {
  branch: string | null;
  head: string;
  dirty: boolean;
  ahead?: number;
  behind?: number;
};
export type ProjectBranches = {
  current: string | null;
  local: string[];
  remote: string[];
};
export type DirectoryEntry = {
  name: string;
  path: string;
  hidden: boolean;
  isGitRoot: boolean;
};
export type DirectoryListing = {
  path: string;
  displayPath: string;
  parent: string | null;
  home: string;
  entries: DirectoryEntry[];
  truncated: boolean;
};
export type AddProject = { path: string; name?: string };
export type RenameProject = { name: string };
