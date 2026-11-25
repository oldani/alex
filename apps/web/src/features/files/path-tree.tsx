import { useEffect, useRef, useState } from "react";
import { Menu as MenuPrimitive } from "@base-ui/react/menu";
import {
  FileTree,
  useFileTree,
  useFileTreeSelector,
} from "@pierre/trees/react";
import type { ContextMenuOpenContext } from "@pierre/trees";
import type { Change } from "@plugins/files/contract";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { useIsMobile } from "@/hooks/use-mobile";

/** One action in a tree row's menu. */
export type MenuItem = {
  label: string;
  onSelect: () => void;
  destructive?: boolean;
};
/** The actions for a row; an empty list shows no menu (and a folder hides its row button). */
export type RowMenu = (item: {
  kind: "file" | "directory";
  path: string;
}) => MenuItem[];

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
  touch,
  changes,
  memory,
  menu,
  fit = false,
  search = false,
}: {
  paths: readonly string[];
  /** Names this tree's open folders in `openFolders`. */
  memory: string;
  onOpen: (path: string) => void;
  /** A phone or a coarse pointer: taller rows and an always-visible menu button. */
  touch: boolean;
  changes?: readonly Change[];
  /** Each row's actions, opened from its row button. */
  menu?: RowMenu;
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
    itemHeight: touch ? 44 : 28,
    ...(changes ? { gitStatus: changes.map(gitStatus) } : {}),
    ...(menu
      ? {
          // Pierre shows one row button for every row; a folder, whose menu is empty, hides it.
          unsafeCSS: `*:has(> [data-type="context-menu-anchor"]):has([data-item-type="folder"][data-item-context-hover="true"]) > [data-type="context-menu-anchor"] { display: none !important; }`,
          composition: {
            contextMenu: {
              enabled: true,
              triggerMode: "button",
              buttonVisibility: touch ? "always" : "when-needed",
            },
          },
        }
      : {}),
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
  const actions = useRef(menu);
  actions.current = menu;
  return (
    <FileTree
      model={model}
      className={fit ? undefined : "h-full min-h-0"}
      style={{
        colorScheme: "inherit",
        // Blend into the panel instead of Pierre's own surface.
        ["--trees-bg-override" as string]: "var(--background)",
        ["--trees-font-size-override" as string]: "var(--text-base)",
        // A 44px row button on touch.
        ...(touch
          ? { ["--trees-action-lane-width-override" as string]: "44px" }
          : {}),
        ...(fit ? { height: rows * model.getItemHeight() } : {}),
      }}
      {...(menu
        ? {
            renderContextMenu: (item, context) => (
              <RowMenuPopup
                items={
                  actions.current?.({
                    kind: item.kind,
                    path: item.path.replace(/\/$/, ""),
                  }) ?? []
                }
                context={context}
              />
            ),
          }
        : {})}
    />
  );
}
/** The open row's menu, anchored to its row button. */
function RowMenuPopup({
  items,
  context,
}: {
  items: MenuItem[];
  context: ContextMenuOpenContext;
}) {
  useEffect(() => {
    if (!items.length) context.close();
  }, [items.length, context]);
  if (!items.length) return null;
  return (
    <MenuPrimitive.Root
      open
      onOpenChange={(open) => {
        if (!open) context.close();
      }}
    >
      <MenuPrimitive.Portal>
        <MenuPrimitive.Positioner
          className="isolate z-50 outline-none"
          anchor={context.anchorElement}
          align="end"
          sideOffset={4}
        >
          <MenuPrimitive.Popup
            data-file-tree-context-menu-root="true"
            className="z-50 min-w-40 overflow-hidden rounded-2xl bg-popover p-1 text-popover-foreground shadow-lg ring-1 ring-foreground/5 outline-none dark:ring-foreground/10"
          >
            {items.map((item) => (
              <DropdownMenuItem
                key={item.label}
                variant={item.destructive ? "destructive" : "default"}
                className="pointer-coarse:min-h-11"
                onClick={() => {
                  context.close();
                  item.onSelect();
                }}
              >
                {item.label}
              </DropdownMenuItem>
            ))}
          </MenuPrimitive.Popup>
        </MenuPrimitive.Positioner>
      </MenuPrimitive.Portal>
    </MenuPrimitive.Root>
  );
}
/** Whether the primary pointer is coarse (a finger), on any screen size. */
function useCoarsePointer() {
  const [coarse, setCoarse] = useState(
    () =>
      typeof matchMedia === "function" &&
      matchMedia("(pointer: coarse)").matches,
  );
  useEffect(() => {
    if (typeof matchMedia !== "function") return;
    const query = matchMedia("(pointer: coarse)");
    const changed = () => setCoarse(query.matches);
    query.addEventListener("change", changed);
    return () => query.removeEventListener("change", changed);
  }, []);
  return coarse;
}
export function PathTree(props: Omit<Parameters<typeof Tree>[0], "touch">) {
  const mobile = useIsMobile();
  const coarse = useCoarsePointer();
  const touch = mobile || coarse;
  // Row height is fixed when the tree is created.
  return <Tree key={String(touch)} touch={touch} {...props} />;
}
