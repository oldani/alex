import { bool, defineTable, evolveTable, int, str } from "@alex/app/v1";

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

/** Each version's content, written once. `callId` is the model's call ID of the call that wrote it. */
const ArtifactVersionsV1 = defineTable("artifact_versions", {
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

/**
 * Version 2 records the Durable task that wrote each version (`task`): a recovered task finds its row and answers it,
 * while another task with the same model call ID writes its own. `owner` is the task that made the call when it was
 * nested (a codemode script's), for the script's card. Rows from version 1 keep 0 in both: their tasks were settled
 * before the upgrade, except one interrupted exactly across it, which could write one extra identical version.
 */
export const ArtifactVersions = evolveTable(ArtifactVersionsV1, (t) =>
  t
    .add("task", int({ default: 0 }))
    .add("owner", int({ default: 0 }))
    .dropIndex("by_call")
    .index("by_task", ["task"])
    .index("by_owner", ["owner"]),
);
