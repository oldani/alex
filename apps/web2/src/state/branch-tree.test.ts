import { describe, expect, it } from "vitest";
import { treeRows } from "./branch-tree";

const node = (entry: string, parent: string | null, branch = "1") => ({
  entry,
  parent,
  branch,
  role: "user" as const,
  text: entry,
});

describe("treeRows", () => {
  it("indents only below a fork and marks the path to the current position", () => {
    const rows = treeRows({
      nodes: [
        node("1", null),
        node("2", "1"),
        node("3", "2"),
        node("4", "2", "5"),
      ],
      branches: [
        { id: "1", label: null },
        { id: "5", label: "retry" },
      ],
      current: "5",
      position: "4",
    });
    expect(rows.map((r) => [r.node.entry, r.depth, r.onPath])).toEqual([
      ["1", 0, true],
      ["2", 0, true],
      ["3", 1, false],
      ["4", 1, true],
    ]);
    expect(rows[3]?.label).toBe("retry");
  });
});
