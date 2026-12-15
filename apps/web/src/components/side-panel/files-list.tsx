import { Copy, Trash2 } from "@lucide/solid";
import type { GitStatusEntry } from "@pierre/trees";
import { ReadBoundary } from "./read-boundary";
import { createMemo, createSignal, Show, useContext } from "solid-js";
import {
  FileTree,
  type FileTreeApi,
  type RowMenu,
} from "@/components/pierre/file-tree";
import {
  createMenuController,
  Menu,
  MenuContent,
  MenuItem,
} from "@/components/ui/menu";
import { errorText } from "@/lib/errors";
import { AppStateContext } from "@/state/app-state";
import { fileName, PanelContext } from "./panel-context";

const treeStatus = {
  modified: "modified",
  added: "added",
  deleted: "deleted",
  untracked: "untracked",
  conflicted: "modified",
} as const;

/** Pierre's compact row height at the default 16px text size. */
const COMPACT_ROW = 24;

/** The project's files as Pierre's tree, with git status. */
export function FilesList() {
  const panel = useContext(PanelContext);
  const state = useContext(AppStateContext);
  const listing = createMemo(() => panel.query.files());
  const gitStatus = createMemo((): GitStatusEntry[] =>
    (panel.files.changes() ?? []).map((change) => ({
      path: change.path,
      status: treeStatus[change.status],
    })),
  );
  let tree: FileTreeApi | undefined;
  const remove = (path: string) =>
    panel.files.remove(path).then(
      () => panel.toast(`Deleted ${fileName(path)}`),
      (error: unknown) => panel.toast(errorText(error)),
    );
  const rowMenu = createMenuController();
  /** The row whose menu is open, or was last. */
  const [row, setRow] = createSignal<RowMenu>();
  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <Menu
        controller={rowMenu}
        onOpenChange={(open) => {
          if (!open) row()?.close();
        }}
      >
        <MenuContent
          data-file-tree-context-menu-root="true"
          side="bottom"
          align="end"
          finalFocus="none"
        >
          <Show when={row()}>
            {(row) => (
              <>
                <MenuItem
                  onSelect={() =>
                    void navigator.clipboard?.writeText(row().path)
                  }
                >
                  <Copy size={16} class="text-muted-foreground" />
                  Copy path
                </MenuItem>
                <Show when={row().kind === "file"}>
                  <MenuItem onSelect={() => void remove(row().path)}>
                    <Trash2 size={16} class="text-muted-foreground" />
                    Delete
                  </MenuItem>
                </Show>
              </>
            )}
          </Show>
        </MenuContent>
      </Menu>
      <ReadBoundary loading="Loading files…">
        <Show when={listing().truncated}>
          <p class="px-3 py-2 text-xs text-muted-foreground">
            Showing the first 50,000 files.
          </p>
        </Show>
        {/* Pierre's rows have a fixed height in pixels: a new text size builds the tree anew. */}
        <Show when={state.textSize.rem()} keyed>
          {(rem) => (
            <FileTree
              itemHeight={Math.round((COMPACT_ROW * rem) / 16)}
              paths={listing().paths}
              gitStatus={gitStatus()}
              expanded={state.tree.expanded(panel.key)}
              onExpandedChange={(expanded) =>
                state.tree.setExpanded(panel.key, expanded)
              }
              onOpen={(path) =>
                panel.stack.open({ kind: "file", path }, () =>
                  tree?.focusPath(path),
                )
              }
              label="Files"
              onRowMenu={(menu) => {
                setRow(menu);
                void rowMenu.open({ anchor: menu.anchor });
              }}
              onRowMenuClose={() => rowMenu.close()}
              ref={(api) => (tree = api)}
            />
          )}
        </Show>
      </ReadBoundary>
    </div>
  );
}
