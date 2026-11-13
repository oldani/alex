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
  remote,
  str,
  union,
  conversationHost,
  type Static,
} from "@alex/app/v1";

export const fileChange = obj({
  path: str(),
  status: oneOf(["added", "modified", "deleted"]),
  additions: int(),
  deletions: int(),
  binary: bool(),
});
export const repo = nullable(
  obj({ root: str(), branch: nullable(str()), head: nullable(str()) }),
);
export const side = union([
  obj({ kind: lit("text"), text: str() }),
  obj({ kind: lit("missing") }),
  obj({ kind: lit("binary"), size: int() }),
  obj({ kind: lit("tooLarge"), size: int() }),
  obj({ kind: lit("unavailable") }),
]);
export const fileDiff = obj({
  path: str(),
  status: oneOf(["added", "modified", "deleted"]),
  old: side,
  new: side,
});
/** The conversation's diffs, bounded; `more` lists the changed paths whose contents were left out. */
export const diffBatch = obj({ files: arr(fileDiff), more: arr(str()) });
export type DiffBatch = Static<typeof diffBatch>;
export type Side = Static<typeof side>;
export type FileDiff = Static<typeof fileDiff>;
export type FileChange = Static<typeof fileChange>;
export type Repo = Static<typeof repo>;
const path = str({ min: 1, max: 4096 });
const methods = {
  files: method(obj({}), obj({ paths: arr(str()), truncated: bool() })),
  read: method(obj({ path }), side),
  diff: method(obj({ path }), fileDiff),
  diffs: method(obj({}), diffBatch),
};
const state = {
  repo,
  /** Changes whenever the shown changes or their contents may have changed. */
  revision: int(),
  changes: arr(fileChange),
};
export const FilesData = local("alex.files-data", {
  version: 1,
  params: {},
  members: {
    ...state,
    ...methods,
    /** Watches the folder for edits made outside tool rounds until `unwatch`. */
    watch: method(obj({})),
    unwatch: method(obj({})),
  },
});
/** `watch`: hold this while the files panel is open, so idle edits show up. */
export const ConversationFiles = remote("alex.conversation-files", {
  version: 1,
  params: { conversation: str(), watch: bool() },
  hostAddress: conversationHost,
  variants: { owner: { state, methods } },
});
