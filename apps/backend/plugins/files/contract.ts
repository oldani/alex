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
} from "@alex/app/v1";

export const change = obj({
  path: str(),
  status: oneOf(["added", "modified", "deleted", "untracked", "conflicted"]),
});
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
const methods = {
  files: method(obj({}), obj({ paths: arr(str()), truncated: bool() })),
  read: method(obj({ path }), side),
  /** Without `commit`: HEAD against disk. With it: the commit's first parent against the commit. */
  diff: method(obj({ path, commit: opt(hash) }), fileDiff),
  /** The branch's commits that touch the folder, newest first. */
  log: method(
    obj({ skip: int({ min: 0 }), limit: int({ min: 1, max: 200 }) }),
    obj({ commits: arr(commitSummary), more: bool() }),
  ),
  commit: method(obj({ hash }), commitDetail),
};
const state = {
  repo,
  /** Raised by every refresh: open views reload their file or list. */
  revision: int(),
  /** Uncommitted changes in the folder, against HEAD. */
  changes: arr(change),
  truncated: bool(),
};
/** A folder's files and Git state, watched for edits made outside tool rounds between `watch` and `unwatch`. */
const folder = {
  ...state,
  ...methods,
  watch: method(obj({})),
  unwatch: method(obj({})),
};
export const FilesData = local("alex.files-data", {
  version: 2,
  params: {},
  members: folder,
});
/** `watch`: hold this while a files panel is open, so edits made outside tool rounds show up. */
export const ConversationFiles = remote("alex.conversation-files", {
  version: 2,
  params: { conversation: str(), watch: bool() },
  hostAddress: conversationHost,
  variants: { owner: { state, methods } },
});
/** One project checkout on the server, shared by every preview of it. */
export const ProjectFolder = local("alex.project-folder", {
  version: 1,
  params: { project: str({ min: 1 }) },
  members: folder,
});
/** Read-only project checkout preview, without a conversation worker. `watch` as in `ConversationFiles`. */
export const ProjectFiles = remote("alex.project-files", {
  version: 1,
  params: { project: str({ min: 1 }), watch: bool() },
  hostAddress: serverHost,
  variants: { owner: { state, methods } },
});
