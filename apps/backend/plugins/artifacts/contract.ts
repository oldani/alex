// Artifacts (docs/architecture.md#artifacts-run-in-sandboxed-frames): the HTML pages and Markdown documents the agent writes for the owner.
// Each version is a snapshot in the conversation's worker store, written once.
import {
  arr,
  bool,
  int,
  local,
  method,
  num,
  obj,
  oneOf,
  opt,
  remote,
  str,
  conversationHost,
  type Static,
  type ConversationId,
} from "@alex/app/v1";

/** An artifact's ID: a lowercase slug, unique in its conversation. */
export const ARTIFACT_ID = "^[a-z0-9][a-z0-9-]{0,63}$";
/** The largest version, in bytes of UTF-8. */
export const MAX_ARTIFACT_BYTES = 2 * 1024 * 1024;

export const artifactId = str({ pattern: ARTIFACT_ID });
export const artifactKind = oneOf(["html", "md"]);
export type ArtifactKind = Static<typeof artifactKind>;
/** An artifact as lists show it, without content. `version` is the latest. */
export const artifactSummary = obj({
  id: artifactId,
  kind: artifactKind,
  title: str(),
  version: int({ min: 1 }),
  createdAt: num(),
  updatedAt: num(),
  deleted: bool(),
});
export type ArtifactSummary = Static<typeof artifactSummary>;
const ref = {
  id: artifactId,
  kind: artifactKind,
  title: str(),
  version: int({ min: 1 }),
};
/** One version of an artifact: what each tool action answers. `title` and `kind` are the artifact's. */
export const artifactRef = obj(ref);
export type ArtifactRef = Static<typeof artifactRef>;
/** A version with its content. */
export const artifactVersion = obj({ ...ref, content: str() });
export type ArtifactVersion = Static<typeof artifactVersion>;
/** An `artifact` result's `details`, and a codemode call's for each nested write: what the transcript's cards show. */
export const artifactDetails = obj({
  artifact: obj({ ...ref, deleted: opt(bool()) }),
});
export type ArtifactDetails = Static<typeof artifactDetails>;
const readArgs = obj({ id: artifactId, version: opt(int({ min: 1 })) });
const state = {
  /** Every artifact, deleted ones included, newest first. */
  artifacts: arr(artifactSummary),
};
const methods = {
  /** A version (default the latest) of an artifact that isn't deleted. */
  read: method(readArgs, artifactVersion),
};
/** The conversation's artifacts in the worker. The agent writes them through the `artifact` tool. */
export const ArtifactData = local("alex.artifact-data", {
  version: 1,
  params: {},
  members: { ...state, ...methods },
});
export const ConversationArtifacts = remote("alex.conversation-artifacts", {
  // 2: a new base (ticks replaced variants; older versions are refused, their pages reload).
  version: 2,
  params: { conversation: str<ConversationId>() },
  hostAddress: conversationHost,
  state,
  methods,
});
