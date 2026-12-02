import { createStore } from "solid-js";

export type Section = "working" | "settled" | "staged" | "unstaged" | "commits";

/** How the owner left a file tree: its open folders and where it was scrolled. */
export type TreeView = { expanded: readonly string[]; scrollTop: number };

const closedTree: TreeView = { expanded: [], scrollTop: 0 };

/** How the owner left collapsible parts of the page, kept in page memory. */
export function createUiMemory() {
  const [ui, setUi] = createStore<{
    sections: Record<Section, boolean>;
    /** The file tree, per checkout. */
    trees: Record<string, TreeView>;
    firstLoad: boolean;
  }>({
    sections: {
      working: false,
      settled: false,
      staged: true,
      unstaged: true,
      commits: true,
    },
    trees: {},
    firstLoad: true,
  });
  return {
    sections: {
      open: (section: Section) => ui.sections[section],
      setOpen: (section: Section, open: boolean) =>
        setUi((u) => {
          u.sections[section] = open;
        }),
    },
    tree: {
      view: (key: string): TreeView => ui.trees[key] ?? closedTree,
      setView: (key: string, view: TreeView) =>
        setUi((u) => {
          u.trees[key] = view;
        }),
    },
    firstLoad: () => ui.firstLoad,
    endFirstLoad: () =>
      setUi((u) => {
        u.firstLoad = false;
      }),
  };
}
