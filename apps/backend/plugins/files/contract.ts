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

const entry = str({ pattern: "^[1-9][0-9]*$" });
export const fileChange = obj({
  path: str(),
  status: oneOf(["added", "modified", "deleted"]),
  additions: int(),
  deletions: int(),
  binary: bool(),
});
export const step = obj({
  entry,
  turn: entry,
  untracked: bool(),
  files: arr(fileChange),
  more: int(),
});
export const repo = nullable(
  obj({ root: str(), branch: nullable(str()), head: nullable(str()) }),
);
export const changesView = union([
  obj({ kind: lit("conversation") }),
  obj({ kind: lit("turn"), turn: entry }),
  obj({ kind: lit("step"), entry }),
]);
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
export const diffBatch = obj({
  files: arr(fileDiff),
  more: arr(str()),
  changes: arr(fileChange),
});
export type DiffBatch = Static<typeof diffBatch>;
export type Side = Static<typeof side>;
export type FileDiff = Static<typeof fileDiff>;
const path = str({ min: 1, max: 4096 });
const methods = {
  files: method(obj({}), obj({ paths: arr(str()), truncated: bool() })),
  read: method(obj({ path }), side),
  diff: method(obj({ path, view: changesView }), fileDiff),
  diffs: method(obj({ view: changesView }), diffBatch),
};
export type FileChange = Static<typeof fileChange>;
export type Step = Static<typeof step>;
export type Repo = Static<typeof repo>;
export type ChangesView = Static<typeof changesView>;
const state = {
  repo,
  revision: int(),
  changes: arr(fileChange),
  steps: arr(step),
};
export const FilesData = local("alex.files-data", {
  version: 1,
  params: {},
  members: {
    ...state,
    ...methods,
    hold: method(obj({})),
    releaseHolder: method(obj({})),
    begin: method(obj({})),
    beforeTool: method(obj({})),
    afterTools: method(obj({ entry, turn: entry })),
  },
});
export const ConversationFiles = remote("alex.conversation-files", {
  version: 1,
  params: { conversation: str() },
  hostAddress: conversationHost,
  variants: { owner: { state, methods } },
});
