import { FileTree as PierreTree, type GitStatusEntry } from "@pierre/trees";
import { createEffect, onSettled } from "solid-js";
import { treeStyles } from "./theme";

export type FileTreeApi = { focusPath(path: string): void };

/**
 * A row's menu, which the owner renders: its row stays marked until `close()`. Mark the menu's root with
 * `data-file-tree-context-menu-root`, so pressing it doesn't close the row's state.
 */
export type RowMenu = {
  /** Without a folder's trailing slash. */
  path: string;
  kind: "file" | "directory";
  /** Where the menu opens: the row's menu button, or the pointer. */
  anchor: { getBoundingClientRect(): DOMRect };
  close(): void;
};

/** A finger: Pierre's row menu button follows the hovered row, which a tap selects first. */
const coarsePointer = () =>
  typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;

/** The width of each row's menu button on a touch screen. */
const TOUCH_LANE = "44px";

/**
 * Opens the menu of a row whose always-shown menu button was tapped. Pierre draws that button for show only, so the
 * tap reaches the row, which would open the file.
 */
function laneTap(event: MouseEvent, open: (menu: RowMenu) => void) {
  const row = event
    .composedPath()
    .find(
      (node): node is HTMLElement =>
        node instanceof HTMLElement && node.dataset.type === "item",
    );
  const lane = row?.querySelector<HTMLElement>('[data-item-section="action"]');
  if (
    !row?.dataset.itemPath ||
    !lane?.querySelector("[data-item-action-affordance]")
  )
    return;
  const { left, right } = lane.getBoundingClientRect();
  if (event.clientX < left || event.clientX > right) return;
  event.preventDefault();
  event.stopPropagation();
  open({
    path: row.dataset.itemPath.replace(/\/$/, ""),
    kind: row.dataset.itemType === "folder" ? "directory" : "file",
    anchor: lane,
    close: () => {},
  });
}

/** Pierre's file tree: search, compact rows, git status. Pressing a file opens it. */
export function FileTree(props: {
  paths: readonly string[];
  gitStatus: readonly GitStatusEntry[];
  expanded: readonly string[];
  onExpandedChange: (expanded: string[]) => void;
  onOpen: (path: string) => void;
  label: string;
  /** Opens a row's menu, from a right-click, a long press, Shift+F10 or the row's menu button. `onRowMenuClose` follows the tree closing it. */
  onRowMenu?: (menu: RowMenu) => void;
  onRowMenuClose?: () => void;
  /** Rows in pixels: Pierre virtualizes with a fixed height. Read once, when the tree is built. */
  itemHeight: number;
  ref?: (api: FileTreeApi) => void;
}) {
  let host: HTMLDivElement | undefined;
  let tree: PierreTree | undefined;
  /** Read once, like the row height: the tree is built for it. */
  const touch = coarsePointer();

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
    const onTap = (event: MouseEvent) => {
      if (props.onRowMenu) laneTap(event, props.onRowMenu);
    };
    // Before the tree's own listeners, inside its shadow root.
    host.addEventListener("click", onTap, true);
    const instance = new PierreTree({
      paths: props.paths,
      search: true,
      density: "compact",
      itemHeight: props.itemHeight,
      initialExpansion: "closed",
      initialExpandedPaths: props.expanded,
      gitStatus: props.gitStatus,
      composition: {
        contextMenu: {
          enabled: Boolean(props.onRowMenu),
          triggerMode: "both",
          buttonVisibility: touch ? "always" : "when-needed",
          onOpen: (item, context) => {
            const rect = context.anchorRect;
            props.onRowMenu?.({
              path: item.path.replace(/\/$/, ""),
              kind: item.kind,
              anchor: {
                getBoundingClientRect: () =>
                  new DOMRect(rect.x, rect.y, rect.width, rect.height),
              },
              close: () => context.close(),
            });
          },
          onClose: () => props.onRowMenuClose?.(),
        },
      },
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
      host?.removeEventListener("click", onTap, true);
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
      style={
        touch
          ? { ...treeStyles, "--trees-action-lane-width-override": TOUCH_LANE }
          : treeStyles
      }
    />
  );
}
