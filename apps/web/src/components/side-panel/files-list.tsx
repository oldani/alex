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
  return (
    <div class="flex min-h-0 flex-1 flex-col">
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
              ref={(api) => (tree = api)}
            />
          )}
        </Show>
      </ReadBoundary>
    </div>
  );
}
