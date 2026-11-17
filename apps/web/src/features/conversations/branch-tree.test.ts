import { expect, it } from "vitest";
import type { BranchTree, TreeNode } from "@plugins/chat/contract";
import { initialRow, layout, move } from "./branch-tree";

const node = (
  entry: number,
  parent: number | null,
  branch = 1,
  role: TreeNode["role"] = entry % 2 ? "user" : "assistant",
): TreeNode => ({
  entry: String(entry),
  parent: parent === null ? null : String(parent),
  branch: String(branch),
  role,
  text: `message ${entry}`,
});

/** 1 → 2 → 3 → 4 on branch 1; branch 5 continues after 2 with 6 → 7. */
const tree: BranchTree = {
  nodes: [
    node(1, null),
    node(2, 1),
    node(3, 2),
    node(4, 3),
    node(6, 2, 5, "user"),
    node(7, 6, 5, "assistant"),
  ],
  branches: [
    { id: "1", label: null },
    { id: "5", label: "message 2" },
  ],
  current: "5",
  position: "7",
};

it("indents only where a node has two or more children", () => {
  const rows = layout(tree);
  expect(
    rows.map((row) => [row.node.entry, row.depth, row.onPath, row.label]),
  ).toEqual([
    ["1", 0, true, null],
    ["2", 0, true, undefined],
    ["3", 1, false, undefined],
    ["4", 1, false, undefined],
    ["6", 1, true, "message 2"],
    ["7", 1, true, undefined],
  ]);
  expect(rows[1]?.branchPoint).toBe(true);
  expect(
    rows.filter((row) => row.branchStart).map((row) => row.node.entry),
  ).toEqual(["1", "6"]);
});

it("starts at the current position and moves by row or by branch point", () => {
  const rows = layout(tree);
  const start = initialRow(rows, tree);
  expect(rows[start]?.node.entry).toBe("7");
  expect(move(rows, start, "ArrowDown")).toBe(start);
  expect(move(rows, start, "ArrowUp")).toBe(start - 1);
  expect(rows[move(rows, start, "ArrowLeft")]?.node.entry).toBe("6");
  expect(rows[move(rows, 4, "ArrowLeft")]?.node.entry).toBe("2");
  expect(rows[move(rows, 1, "ArrowRight")]?.node.entry).toBe("6");
  expect(move(rows, 3, "Home")).toBe(0);
  expect(move(rows, 0, "End")).toBe(rows.length - 1);
  const fresh = { ...tree, position: null };
  expect(initialRow(layout(fresh), fresh)).toBe(0);
});
