import { FileTree as PierreTree, type GitStatusEntry } from "@pierre/trees";
import { createEffect, onSettled } from "solid-js";
import { treeStyles } from "./theme";

export type FileTreeApi = { focusPath(path: string): void };

/** Pierre's file tree: search, compact rows, git status. Pressing a file opens it. */
export function FileTree(props: {
  paths: readonly string[];
  gitStatus: readonly GitStatusEntry[];
  expanded: readonly string[];
  onExpandedChange: (expanded: string[]) => void;
  onOpen: (path: string) => void;
  label: string;
  /** Rows in pixels: Pierre virtualizes with a fixed height. Read once, when the tree is built. */
  itemHeight: number;
  ref?: (api: FileTreeApi) => void;
}) {
  let host: HTMLDivElement | undefined;
  let tree: PierreTree | undefined;

  const directories = (paths: readonly string[]) => {
    const all = new Set<string>();
    for (const path of paths) {
      const parts = path.split("/");
      for (let i = 1; i < parts.length; i++)
        all.add(`${parts.slice(0, i).join("/")}/`);
    }
    return all;
  };
  const expandedNow = () => {
    if (!tree) return [];
    const open: string[] = [];
    for (const dir of directories(props.paths)) {
      const item = tree.getItem(dir);
      if (item && "isExpanded" in item && item.isExpanded()) open.push(dir);
    }
    return open;
  };

  onSettled(() => {
    if (!host) return;
    const instance = new PierreTree({
      paths: props.paths,
      search: true,
      density: "compact",
      itemHeight: props.itemHeight,
      initialExpansion: "closed",
      initialExpandedPaths: props.expanded,
      gitStatus: props.gitStatus,
      onSelectionChange: (selected) => {
        const path = selected[0];
        if (!path || path.endsWith("/")) return;
        props.onOpen(path);
        queueMicrotask(() => instance.getItem(path)?.deselect());
      },
    });
    tree = instance;
    instance.render({ containerWrapper: host });
    props.ref?.({
      focusPath: (path) => {
        instance.scrollToPath(path, { focus: true });
        instance.focusPath(path);
      },
    });
    return () => {
      props.onExpandedChange(expandedNow());
      instance.cleanUp();
      tree = undefined;
    };
  });

  createEffect(
    () => props.paths,
    (paths) => {
      tree?.resetPaths(paths, { initialExpandedPaths: expandedNow() });
    },
    { defer: true },
  );
  createEffect(
    () => props.gitStatus,
    (status) => tree?.setGitStatus(status),
    { defer: true },
  );

  return (
    <div
      ref={(element) => (host = element)}
      role="region"
      aria-label={props.label}
      class="min-h-0 flex-1"
      style={treeStyles}
    />
  );
}
