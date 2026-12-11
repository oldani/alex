import {
  defineTable,
  evolveTable,
  str,
  int,
  bool,
  json,
  modelSchema,
  type ConversationId,
  type ProjectId,
} from "@alex/app/v1";

const RowsV1 = defineTable("conversations", {
  version: 1,
  columns: {
    id: str<ConversationId>(),
    title: str(),
    titleSource: str(),
    /** "" for a conversation without a project. */
    projectId: str<ProjectId | "">(),
    cwd: str(),
    scratch: bool(),
    model: json(modelSchema, { version: 1 }),
    thinking: str(),
    settled: bool(),
    createdAt: int(),
    updatedAt: int(),
    lastAnswer: int(),
    readThrough: int(),
  },
  key: ["id"],
  indexes: { by_updated: ["updatedAt"] },
});
/** Version 2 keeps the create's request ID: a retried create answers its row. */
export const Rows = evolveTable(RowsV1, (t) =>
  t.add("requestId", str({ default: "" })),
);
