import { useEffect, useRef } from "react";
import {
  FileTree,
  useFileTree,
  useFileTreeSelector,
} from "@pierre/trees/react";
import type { Change } from "@plugins/files/contract";
import { useIsMobile } from "@/hooks/use-mobile";

/** Pierre has no conflict status. */
const gitStatus = (change: Change) => ({
  path: change.path,
  status: change.status === "conflicted" ? "modified" : change.status,
});

/**
 * A Pierre tree of `paths` that opens a file on tap. New paths keep the folders that are open, so a refresh never
 * collapses what the owner expanded. `fit` sizes it to its rows, for a tree inside a scrolling page.
 */
function Tree({
  paths,
  onOpen,
  mobile,
  changes,
  fit = false,
  search = false,
}: {
  paths: readonly string[];
  onOpen: (path: string) => void;
  mobile: boolean;
  changes?: readonly Change[];
  fit?: boolean;
  search?: boolean;
}) {
  const open = useRef(onOpen);
  open.current = onOpen;
  const tree = useRef<ReturnType<typeof useFileTree>["model"]>(null);
  const { model } = useFileTree({
    paths,
    search,
    // Changes are few and worth seeing at once; a whole folder starts closed.
    initialExpansion: changes ? "open" : "closed",
    flattenEmptyDirectories: Boolean(changes),
    itemHeight: mobile ? 44 : 28,
    ...(changes ? { gitStatus: changes.map(gitStatus) } : {}),
    onSelectionChange: (selected) => {
      const path = selected[0];
      if (!path || path.endsWith("/")) return;
      open.current(path);
      // Deselected so tapping the same file again, after Back, opens it again.
      queueMicrotask(() => tree.current?.getItem(path)?.deselect());
    },
  });
  tree.current = model;
  const shown = useRef(paths.join("\0"));
  useEffect(() => {
    const key = paths.join("\0");
    if (key === shown.current) return;
    shown.current = key;
    const expanded = model
      .getVisibleRows(0, model.getVisibleCount())
      .filter((row) => row.kind === "directory" && row.isExpanded)
      .map((row) => row.path);
    model.resetPaths(paths, { initialExpandedPaths: expanded });
  }, [model, paths]);
  useEffect(() => {
    if (changes) model.setGitStatus(changes.map(gitStatus));
  }, [model, changes]);
  const rows = useFileTreeSelector(model, (m) => m.getVisibleCount());
  return (
    <FileTree
      model={model}
      className={fit ? undefined : "h-full min-h-0"}
      style={{
        colorScheme: "inherit",
        // Blend into the panel instead of Pierre's own surface.
        ["--trees-bg-override" as string]: "var(--background)",
        ...(fit ? { height: rows * model.getItemHeight() } : {}),
      }}
    />
  );
}
export function PathTree(props: Omit<Parameters<typeof Tree>[0], "mobile">) {
  const mobile = useIsMobile();
  // Row height is fixed when the tree is created.
  return <Tree key={String(mobile)} mobile={mobile} {...props} />;
}
