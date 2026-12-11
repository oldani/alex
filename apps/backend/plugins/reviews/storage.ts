import { defineTable, int, json, str, type ConversationId } from "@alex/app/v1";
import { reviewTarget } from "./contract.ts";

/** One row per review conversation, keyed by its ID. */
export const ReviewRows = defineTable("reviews", {
  version: 1,
  columns: {
    id: str<ConversationId>(),
    parent: str<ConversationId>(),
    /** The start's request ID: a retried start answers the same conversation. */
    requestId: str(),
    target: json(reviewTarget, { version: 1 }),
    reports: int(),
    createdAt: int(),
  },
  key: ["id"],
  indexes: { by_parent: ["parent", "createdAt"] },
});

/** One row per report a review sent, by its tool call: a replayed call counts once. */
export const ReportReceipts = defineTable("review_reports", {
  version: 1,
  columns: { review: str(), callId: str(), submissionId: str(), sentAt: int() },
  key: ["review", "callId"],
});
