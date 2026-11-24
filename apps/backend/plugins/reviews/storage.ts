import { defineTable, int, json, str } from "@alex/app/v1";
import { reviewTarget } from "./contract.ts";

/** One row per review conversation, keyed by its ID. */
export const ReviewRows = defineTable("reviews", {
  version: 1,
  columns: {
    id: str(),
    parent: str(),
    /** The start's request ID: a retried start answers the same conversation. */
    requestId: str(),
    target: json(reviewTarget, { version: 1 }),
    reports: int(),
    createdAt: int(),
  },
  key: ["id"],
  indexes: { by_parent: ["parent", "createdAt"] },
});
