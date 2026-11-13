import { defineTable, str, int, bool } from "@alex/app/v1";
export const Steps = defineTable("files_steps", {
  version: 1,
  key: ["entry"],
  columns: {
    entry: str(),
    turn: str(),
    root: str(),
    branch: str(),
    start_tree: str(),
    start_head: str(),
    end_tree: str(),
    end_head: str(),
    untracked: bool(),
    at: int(),
  },
});
export const StepFiles = defineTable("files_step_files", {
  version: 1,
  key: ["entry", "path"],
  columns: {
    entry: str(),
    path: str(),
    status: str(),
    additions: int(),
    deletions: int(),
    binary: bool(),
  },
});
export const Files = defineTable("files_files", {
  version: 1,
  key: ["path"],
  columns: {
    path: str(),
    base_tree: str(),
    first_entry: str(),
    last_entry: str(),
  },
});
export const Pending = defineTable("files_pending", {
  version: 1,
  key: ["id"],
  columns: {
    id: str(),
    tree: str(),
    head: str(),
    at: int(),
    round: bool(),
  },
});
