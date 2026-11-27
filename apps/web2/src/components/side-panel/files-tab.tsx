import type { GitStatusEntry } from "@pierre/trees";
import { createMemo, Loading, Show, useContext } from "solid-js";
import { FileTree, type FileTreeApi } from "@/components/pierre/file-tree";
import { AppStateContext } from "@/state/app-state";
import { Note } from "./diff-view";
import { PanelContext } from "./panel-context";

const treeStatus = {
  modified: "modified",
  added: "added",
  deleted: "deleted",
  untracked: "untracked",
  conflicted: "modified",
} as const;

/** The project's files as Pierre's tree, with git status. */
export function FilesTab() {
  const panel = useContext(PanelContext);
  const state = useContext(AppStateContext);
  const listing = createMemo(() =>
    panel.cached(`${panel.project}:${panel.files.revision() ?? 0}:files`, () =>
      panel.files.files(),
    ),
  );
  const gitStatus = createMemo((): GitStatusEntry[] =>
    (panel.files.changes() ?? []).map((change) => ({
      path: change.path,
      status: treeStatus[change.status],
    })),
  );
  let tree: FileTreeApi | undefined;
  return (
    <div class="flex min-h-0 flex-1 flex-col">
      <Loading fallback={<Note>Loading files…</Note>}>
        <Show when={listing().truncated}>
          <p class="px-3 py-2 text-xs text-muted-foreground">
            Showing the first 50,000 files.
          </p>
        </Show>
        <FileTree
          paths={listing().paths}
          gitStatus={gitStatus()}
          expanded={state.store.ui.expanded[panel.project] ?? []}
          onExpandedChange={(expanded) =>
            state.setStore((s) => {
              s.ui.expanded[panel.project] = expanded;
            })
          }
          onOpen={(path) =>
            panel.stack.open({ kind: "file", path }, () =>
              tree?.focusPath(path),
            )
          }
          label="Files"
          ref={(api) => (tree = api)}
        />
      </Loading>
    </div>
  );
}
