import { FileTree as PierreTree, type GitStatusEntry } from "@pierre/trees";
import { createEffect, onSettled } from "solid-js";
import type { TreeView } from "@/state/ui-memory";
import { treeStyles } from "./theme";

export type FileTreeApi = { focusPath(path: string): void };

/**
 * Pierre's file tree: search, compact rows, git status. Pressing a file opens it. Pierre keeps its scroll position
 * only while mounted, so it starts from `view` and hands back where it was left in `onLeave`.
 */
export function FileTree(props: {
  paths: readonly string[];
  gitStatus: readonly GitStatusEntry[];
  view: TreeView;
  onLeave: (view: TreeView) => void;
  onOpen: (path: string) => void;
  label: string;
  ref?: (api: FileTreeApi | undefined) => void;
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
      initialExpansion: "closed",
      initialExpandedPaths: props.view.expanded,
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
    // Read while scrolling: once unmounted, the scroller reports 0.
    let scrollTop = props.view.scrollTop;
    const shadow = instance.getFileTreeContainer()?.shadowRoot;
    const scroller = () =>
      shadow?.querySelector<HTMLElement>("[data-file-tree-virtualized-scroll]");
    const onScroll = (event: Event) => {
      if (event.target === scroller()) scrollTop = scroller()!.scrollTop;
    };
    shadow?.addEventListener("scroll", onScroll, {
      capture: true,
      passive: true,
    });
    // The rows lay out over a few frames, so it scrolls until the list is tall enough.
    let frame = 0;
    let frames = 0;
    const restore = () => {
      const element = scroller();
      if (element) element.scrollTop = props.view.scrollTop;
      if (
        (!element || element.scrollTop < props.view.scrollTop - 1) &&
        ++frames < 20
      )
        frame = requestAnimationFrame(restore);
    };
    if (props.view.scrollTop > 0) restore();
    props.ref?.({
      focusPath: (path) => {
        instance.scrollToPath(path, { focus: true });
        instance.focusPath(path);
      },
    });
    return () => {
      cancelAnimationFrame(frame);
      shadow?.removeEventListener("scroll", onScroll, { capture: true });
      props.onLeave({ expanded: expandedNow(), scrollTop });
      props.ref?.(undefined);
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
