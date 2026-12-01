import { createStore } from "solid-js";

export type Section = "working" | "settled" | "staged" | "unstaged" | "commits";

/** How the owner left collapsible parts of the page, kept in page memory. */
export function createUiMemory() {
  const [ui, setUi] = createStore<{
    sections: Record<Section, boolean>;
    /** Open folders in the file tree, per checkout. */
    expanded: Record<string, string[]>;
    firstLoad: boolean;
  }>({
    sections: {
      working: false,
      settled: false,
      staged: true,
      unstaged: true,
      commits: true,
    },
    expanded: {},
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
      expanded: (key: string) => ui.expanded[key] ?? [],
      setExpanded: (key: string, folders: string[]) =>
        setUi((u) => {
          u.expanded[key] = folders;
        }),
    },
    firstLoad: () => ui.firstLoad,
    endFirstLoad: () =>
      setUi((u) => {
        u.firstLoad = false;
      }),
  };
}
