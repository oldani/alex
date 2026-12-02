import type { GitStatusEntry } from "@pierre/trees";
import { ReadBoundary } from "./read-boundary";
import { createMemo, Show, useContext } from "solid-js";
import { FileTree, type FileTreeApi } from "@/components/pierre/file-tree";
import { AppStateContext } from "@/state/app-state";
import { PanelContext } from "./panel-context";

const treeStatus = {
  modified: "modified",
  added: "added",
  deleted: "deleted",
  untracked: "untracked",
  conflicted: "modified",
} as const;

/** Each panel's mounted tree: Back renders a new one, so Back focuses the row that opened a file through its stack. */
const trees = new WeakMap<object, FileTreeApi>();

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
  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <ReadBoundary loading="Loading files…">
        <Show when={listing().truncated}>
          <p class="px-3 py-2 text-xs text-muted-foreground">
            Showing the first 50,000 files.
          </p>
        </Show>
        <FileTree
          paths={listing().paths}
          gitStatus={gitStatus()}
          view={state.tree.view(panel.key)}
          onLeave={(view) => state.tree.setView(panel.key, view)}
          onOpen={(path) =>
            panel.stack.open({ kind: "file", path }, () => {
              const tree = trees.get(panel.stack);
              if (!tree) return false;
              tree.focusPath(path);
            })
          }
          label="Files"
          ref={(api) =>
            api ? trees.set(panel.stack, api) : trees.delete(panel.stack)
          }
        />
      </ReadBoundary>
    </div>
  );
}
