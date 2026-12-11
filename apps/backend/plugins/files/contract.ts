import {
  arr,
  bool,
  int,
  lit,
  local,
  method,
  nullable,
  obj,
  oneOf,
  opt,
  remote,
  str,
  union,
  conversationHost,
  serverHost,
  type Static,
  type ConversationId,
  type ProjectId,
} from "@alex/app/v1";

export const change = obj({
  path: str(),
  status: oneOf(["added", "modified", "deleted", "untracked", "conflicted"]),
});
const stagedKind = oneOf(["added", "modified", "deleted"]);
const unstagedKind = oneOf(["added", "modified", "deleted", "untracked"]);
/** An uncommitted change: its combined status (marks, counts), and its index and work-tree parts. */
export const workingChange = obj({
  path: str(),
  status: oneOf(["added", "modified", "deleted", "untracked", "conflicted"]),
  /** HEAD → index; null when the index matches HEAD. */
  staged: nullable(stagedKind),
  /** Index → disk; null when the disk matches the index. */
  unstaged: nullable(unstagedKind),
});
export type WorkingChange = Static<typeof workingChange>;
export const stage = oneOf(["staged", "unstaged"]);
export type Stage = Static<typeof stage>;
export const repo = nullable(
  obj({ branch: nullable(str()), head: nullable(str()) }),
);
export const side = union([
  obj({ kind: lit("text"), text: str() }),
  obj({ kind: lit("missing") }),
  obj({ kind: lit("binary"), size: int() }),
  obj({ kind: lit("tooLarge"), size: int() }),
]);
export const fileDiff = obj({ path: str(), old: side, new: side });
export const commitSummary = obj({
  hash: str(),
  short: str(),
  author: str(),
  /** Committer time, in milliseconds. */
  time: int(),
  subject: str(),
});
export const commitDetail = obj({
  hash: str(),
  author: str(),
  time: int(),
  message: str(),
  files: arr(change),
  truncated: bool(),
});
export type Side = Static<typeof side>;
export type FileDiff = Static<typeof fileDiff>;
export type Change = Static<typeof change>;
export type Repo = Static<typeof repo>;
export type CommitSummary = Static<typeof commitSummary>;
export type CommitDetail = Static<typeof commitDetail>;
const path = str({ min: 1, max: 4096 });
const hash = str({ pattern: "^[0-9a-f]{7,64}$" });
const paths = arr(path, { minItems: 1, maxItems: 1000 });
/** The owner's actions on a folder: a conversation's, or a previewed project checkout. */
const writes = {
  /** Deletes one file from disk. A missing file is already deleted. Folders are refused. */
  remove: method(obj({ path })),
  /** Stages each path's changes, deletions included. */
  stage: method(obj({ paths })),
  /** Puts each path's index entry back to HEAD's. */
  unstage: method(obj({ paths })),
  /** Puts unstaged changes back to the index. Untracked files are deleted. Conflicted paths are refused. */
  discard: method(obj({ paths })),
  /** Named apart from `commit`, which reads one. `all`: stage every change in the folder first. */
  createCommit: method(
    obj({
      message: str({ min: 1, max: 100_000, pattern: "\\S" }),
      all: opt(bool()),
    }),
    obj({ hash }),
  ),
};
const methods = {
  ...writes,
  files: method(obj({}), obj({ paths: arr(str()), truncated: bool() })),
  read: method(obj({ path }), side),
  /**
   * Without `commit` or `stage`: HEAD against disk. With `commit`: the commit's first parent against the commit.
   * `staged`: HEAD against the index. `unstaged`: the index against disk.
   */
  diff: method(obj({ path, commit: opt(hash), stage: opt(stage) }), fileDiff),
  /** The branch's commits that touch the folder, newest first. */
  log: method(
    obj({ skip: int({ min: 0 }), limit: int({ min: 1, max: 200 }) }),
    obj({ commits: arr(commitSummary), more: bool() }),
  ),
  commit: method(obj({ hash }), commitDetail),
  /** Reads the folder's git state again, for changes made outside Alex while nothing watches it. */
  refresh: method(obj({})),
};
const state = {
  repo,
  /** Raised by every refresh: open views reload their file or list. */
  revision: int(),
  /** Uncommitted changes in the folder, against HEAD. */
  changes: arr(workingChange),
  truncated: bool(),
  /** How many changes have a staged part, counting past the first 1,000: Commit or Commit all. */
  staged: int(),
};
/** A folder's files and Git state, watched for edits made outside tool rounds between `watch` and `unwatch`. */
const folder = {
  ...state,
  ...methods,
  watch: method(obj({})),
  unwatch: method(obj({})),
};
export const FilesData = local("alex.files-data", {
  version: 9,
  params: {},
  members: folder,
});
/** `watch`: hold this while a files panel is open, so edits made outside tool rounds show up. */
export const ConversationFiles = remote("alex.conversation-files", {
  // 10: a new base (ticks replaced variants; older versions are refused, their pages reload).
  version: 10,
  params: { conversation: str<ConversationId>(), watch: bool() },
  hostAddress: conversationHost,
  state,
  methods,
});
/** What only a project's own checkout offers: conversations in worktrees stay on their git branch. Its git branches are `Projects.branches`. */
const checkout = {
  /**
   * Checks out a local git branch, or a remote one through its local namesake (tracking it when new). Changes that
   * don't conflict carry over. Refused while a conversation working in this checkout runs.
   */
  switchBranch: method(obj({ name: str({ min: 1, max: 255 }) })),
};
/** One project checkout on the server, shared by every preview of it. */
export const ProjectFolder = local("alex.project-folder", {
  version: 8,
  params: { project: str<ProjectId>({ min: 1 }) },
  members: { ...folder, ...checkout },
});
/** A project checkout, without a conversation worker. `watch` as in `ConversationFiles`. */
export const ProjectFiles = remote("alex.project-files", {
  // 9: a new base (ticks replaced variants; older versions are refused, their pages reload).
  version: 9,
  params: { project: str<ProjectId>({ min: 1 }), watch: bool() },
  hostAddress: serverHost,
  state,
  methods: { ...methods, ...checkout },
});
