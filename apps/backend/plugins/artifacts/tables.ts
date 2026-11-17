import { bool, defineTable, int, str } from "@alex/app/v1";

/** One row per artifact: its kind, title, and latest version. Delete only sets `deleted`. */
export const Artifacts = defineTable("artifacts", {
  version: 1,
  columns: {
    id: str(),
    kind: str(),
    title: str(),
    latest: int(),
    createdAt: int(),
    updatedAt: int(),
    deleted: bool(),
  },
  key: ["id"],
  indexes: { by_updated: ["updatedAt"] },
});

/** Each version's content, written once. `callId` is the tool call that wrote it: a replayed call finds its row. */
export const ArtifactVersions = defineTable("artifact_versions", {
  version: 1,
  columns: {
    id: str(),
    version: int(),
    content: str(),
    bytes: int(),
    callId: str(),
    at: int(),
  },
  key: ["id", "version"],
  indexes: { by_call: ["callId"] },
});
