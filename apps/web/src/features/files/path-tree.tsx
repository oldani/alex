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

/** Open folders by tree, kept for this tab (reloads too), so closing, reopening or reloading keeps them. */
const OPEN_KEY = "alex.files.open";
const openFolders = new Map<string, readonly string[]>(
  (() => {
    try {
      const saved: unknown = JSON.parse(
        sessionStorage.getItem(OPEN_KEY) ?? "[]",
      );
      return Array.isArray(saved)
        ? saved.filter(
            (entry): entry is [string, string[]] =>
              Array.isArray(entry) &&
              typeof entry[0] === "string" &&
              Array.isArray(entry[1]) &&
              entry[1].every((p: unknown) => typeof p === "string"),
          )
        : [];
    } catch {
      return [];
    }
  })(),
);
function remember(memory: string, paths: readonly string[]) {
  openFolders.delete(memory);
  openFolders.set(memory, paths);
  // The 50 most recent trees.
  for (const key of openFolders.keys()) {
    if (openFolders.size <= 50) break;
    openFolders.delete(key);
  }
  try {
    sessionStorage.setItem(OPEN_KEY, JSON.stringify([...openFolders]));
  } catch {
    /* Remembered for this page only. */
  }
}
const expandedRows = (model: ReturnType<typeof useFileTree>["model"]) =>
  model
    .getVisibleRows(0, model.getVisibleCount())
    .filter((row) => row.kind === "directory" && row.isExpanded)
    .map((row) => row.path);

/**
 * A Pierre tree of `paths` that opens a file on tap. New paths keep the folders that are open, so a refresh never
 * collapses what the owner expanded. `fit` sizes it to its rows, for a tree inside a scrolling page.
 */
function Tree({
  paths,
  onOpen,
  mobile,
  changes,
  memory,
  fit = false,
  search = false,
}: {
  paths: readonly string[];
  /** Names this tree's open folders in `openFolders`. */
  memory: string;
  onOpen: (path: string) => void;
  mobile: boolean;
  changes?: readonly Change[];
  fit?: boolean;
  search?: boolean;
}) {
  const open = useRef(onOpen);
  open.current = onOpen;
  const remembered = openFolders.get(memory);
  const tree = useRef<ReturnType<typeof useFileTree>["model"]>(null);
  const { model } = useFileTree({
    paths,
    search,
    // Changes are few and worth seeing at once; a whole folder starts closed.
    initialExpansion: changes ? "open" : "closed",
    flattenEmptyDirectories: Boolean(changes),
    ...(remembered ? { initialExpandedPaths: remembered } : {}),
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
    model.resetPaths(paths, { initialExpandedPaths: expandedRows(model) });
  }, [model, paths]);
  useEffect(() => {
    let last = JSON.stringify(expandedRows(model));
    return model.subscribe(() => {
      const open = expandedRows(model);
      const next = JSON.stringify(open);
      if (next !== last) remember(memory, open);
      last = next;
    });
  }, [model, memory]);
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
        ["--trees-font-size-override" as string]: "var(--text-base)",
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
