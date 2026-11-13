import { defineTable, str } from "@alex/app/v1";
/** A file this conversation changed, with the tree it is compared against. */
export const Counted = defineTable("files_counted", {
  version: 1,
  key: ["path"],
  columns: { path: str(), base_tree: str() },
});
