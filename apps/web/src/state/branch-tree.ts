import type { BranchTree, TreeNode } from "@plugins/chat/contract";

export type TreeRow = {
  node: TreeNode;
  /** Grows only below a node with two or more children, so a line of messages keeps its indent. */
  depth: number;
  /** On the line from the first message to where the next message goes. */
  onPath: boolean;
  /** The first message of its branch, which carries the branch's label. */
  label?: string | null;
};

/** The tree as rows, depth first, children in entry order. */
export function treeRows(tree: BranchTree): TreeRow[] {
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
  const labels = new Map(tree.branches.map((b) => [b.id, b.label]));
  const started = new Set<string>();
  const rows: TreeRow[] = [];
  // A long conversation is a deep chain: walk it with a stack, not recursion.
  const stack = (children.get(null) ?? [])
    .map((node) => ({ node, depth: 0 }))
    .reverse();
  for (let next = stack.pop(); next; next = stack.pop()) {
    const { node, depth } = next;
    const below = children.get(node.entry) ?? [];
    const first = !started.has(node.branch);
    started.add(node.branch);
    rows.push({
      node,
      depth,
      onPath: path.has(node.entry),
      ...(first ? { label: labels.get(node.branch) ?? null } : {}),
    });
    const indent = below.length >= 2 ? depth + 1 : depth;
    for (const child of [...below].reverse())
      stack.push({ node: child, depth: indent });
  }
  return rows;
}
