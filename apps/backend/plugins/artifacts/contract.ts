// Artifacts (docs/architecture.md#artifacts): the HTML pages and Markdown documents the agent writes for the owner.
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
/** One version with its content. `title` and `kind` are the artifact's. */
export const artifactVersion = obj({
  id: artifactId,
  kind: artifactKind,
  title: str(),
  version: int({ min: 1 }),
  content: str(),
});
export type ArtifactVersion = Static<typeof artifactVersion>;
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
  version: 1,
  params: { conversation: str() },
  hostAddress: conversationHost,
  variants: { owner: { state, methods } },
});
