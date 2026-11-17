import type { BranchTree, TreeNode } from "@plugins/chat/contract";

/** One line of the tree picker. */
export type TreeRow = {
  node: TreeNode;
  depth: number;
  /** On the line from the first message to the current position. */
  onPath: boolean;
  /** Two or more nodes continue from here. */
  branchPoint: boolean;
  /** The first message of its branch. */
  branchStart: boolean;
  /** The branch's label, on its first message; null shows the conversation title. */
  label?: string | null;
};

/**
 * The tree's nodes as rows: depth first from the first messages, children in entry order. Indentation grows only
 * where a node has two or more children, so a line of messages stays at one indent (as in pi).
 */
export function layout(tree: BranchTree): TreeRow[] {
  const children = new Map<string | null, TreeNode[]>();
  for (const node of tree.nodes)
    children.set(node.parent, [...(children.get(node.parent) ?? []), node]);
  const byEntry = new Map(tree.nodes.map((node) => [node.entry, node]));
  const path = new Set<string>();
  for (
    let at = tree.position === null ? undefined : byEntry.get(tree.position);
    at;
    at = at.parent === null ? undefined : byEntry.get(at.parent)
  )
    path.add(at.entry);
  const labels = new Map(tree.branches.map((branch) => [branch.id, branch]));
  const started = new Set<string>();
  const rows: TreeRow[] = [];
  // An explicit stack: a long conversation is a deep chain.
  const stack = (children.get(null) ?? [])
    .map((node) => ({ node, depth: 0 }))
    .reverse();
  for (let next = stack.pop(); next; next = stack.pop()) {
    const { node, depth } = next;
    const below = children.get(node.entry) ?? [];
    const branchStart = !started.has(node.branch);
    started.add(node.branch);
    rows.push({
      node,
      depth,
      onPath: path.has(node.entry),
      branchPoint: below.length >= 2,
      branchStart,
      ...(branchStart ? { label: labels.get(node.branch)?.label ?? null } : {}),
    });
    const indent = below.length >= 2 ? depth + 1 : depth;
    for (const child of [...below].reverse())
      stack.push({ node: child, depth: indent });
  }
  return rows;
}

/** The row the selection starts on: the current position, else the first. */
export function initialRow(rows: readonly TreeRow[], tree: BranchTree) {
  return Math.max(
    0,
    rows.findIndex((row) => row.node.entry === tree.position),
  );
}

export type TreeKey =
  | "ArrowUp"
  | "ArrowDown"
  | "ArrowLeft"
  | "ArrowRight"
  | "Home"
  | "End";

/** The selection after `key`: ↑↓ one row, ←→ the previous or next branch point or branch start, Home and End the ends. */
export function move(rows: readonly TreeRow[], index: number, key: TreeKey) {
  const last = rows.length - 1;
  const jump = (row: TreeRow | undefined) =>
    !!row && (row.branchPoint || row.branchStart);
  switch (key) {
    case "ArrowUp":
      return Math.max(0, index - 1);
    case "ArrowDown":
      return Math.min(last, index + 1);
    case "Home":
      return 0;
    case "End":
      return Math.max(0, last);
    case "ArrowLeft": {
      for (let at = index - 1; at >= 0; at--) if (jump(rows[at])) return at;
      return index;
    }
    case "ArrowRight": {
      for (let at = index + 1; at <= last; at++) if (jump(rows[at])) return at;
      return index;
    }
  }
}
