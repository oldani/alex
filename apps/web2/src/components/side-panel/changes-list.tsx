import { Check, Minus, Plus, Undo2 } from "@lucide/solid";
import type { WorkingChange } from "@plugins/files/contract";
import { createMemo, For, Show, useContext } from "solid-js";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { IconButton } from "@/components/ui/icon-button";
import { errorText } from "@/lib/errors";
import { AppStateContext } from "@/state/app-state";
import { branchLabel } from "@/state/git-branch-control";
import { BranchBar } from "./branch-bar";
import { ChangeRow, type RowActions } from "./change-row";
import { ChangeSection } from "./change-section";
import { CommitBox } from "./commit-box";
import { CommitTimeline } from "./commit-timeline";
import { fileName, PanelContext, type ChangeStage } from "./panel-context";

/** Where focus goes after a row's action: the opposite action on the same path, or else its row. */
function refocus(path: string, stage: ChangeStage, action: string) {
  requestAnimationFrame(() => {
    const row = document.querySelector<HTMLElement>(
      `[data-change-row="${stage}"][data-path="${CSS.escape(path)}"]`,
    );
    const target =
      row?.querySelector<HTMLElement>(`[data-action="${action}"]`) ??
      row?.querySelector<HTMLElement>("[data-open]");
    target?.focus();
  });
}

export function useRowActions(): RowActions {
  const panel = useContext(PanelContext);
  const fail = (error: unknown) => panel.toast(errorText(error));
  return {
    stage: (path) =>
      panel.files
        .stage([path])
        .then(() => refocus(path, "staged", "unstage"), fail),
    unstage: (path) =>
      panel.files
        .unstage([path])
        .then(() => refocus(path, "unstaged", "stage"), fail),
    discard: (path) =>
      panel.files.discard([path]).then(() => {
        panel.toast(`Discarded changes to ${fileName(path)}`);
        refocus(path, "staged", "unstage");
      }, fail),
  };
}

export function ChangesList() {
  const panel = useContext(PanelContext);
  const state = useContext(AppStateContext);
  const actions = useRowActions();
  const changes = () => panel.files.changes() ?? [];
  const staged = createMemo(() => changes().filter((c) => c.staged !== null));
  const unstaged = createMemo(() =>
    changes().filter((c) => c.unstaged !== null),
  );
  const branch = () => {
    const repo = panel.files.repo();
    return repo ? branchLabel(repo.branch, repo.head) : "";
  };
  const setSection =
    (name: "staged" | "unstaged" | "commits") => (open: boolean) =>
      state.sections.setOpen(name, open);
  const all = (list: readonly WorkingChange[]) => list.map((c) => c.path);
  /** The server lists at most 1,000 changes: list actions then cover only what's shown, and say so. */
  const capped = () => panel.files.truncated() === true;
  const shown = () => (capped() ? " shown" : "");
  const discardable = createMemo(() =>
    unstaged().filter((c) => c.status !== "conflicted"),
  );
  const run = (work: Promise<unknown>) =>
    work.catch((error: unknown) => panel.toast(errorText(error)));

  const rows = (list: readonly WorkingChange[], stage: ChangeStage) => (
    <ul class="flex flex-col px-1">
      <For each={list} keyed={(change) => change.path}>
        {(change) => (
          <ChangeRow
            change={change()}
            stage={stage}
            actions={actions}
            onOpen={() =>
              panel.stack.open(
                { kind: "diff", path: change().path, stage },
                `[data-change-row="${stage}"][data-path="${CSS.escape(change().path)}"] [data-open]`,
              )
            }
          />
        )}
      </For>
    </ul>
  );

  return (
    <div
      data-view-scroll
      class="min-h-0 flex-1 overflow-auto overscroll-contain py-2"
    >
      <BranchBar repo={panel.files.repo()} />
      <Show
        when={panel.files.changes() !== undefined}
        fallback={
          <Unread error={panel.files.error()} retry={panel.files.retry} />
        }
      >
        <Show
          when={changes().length > 0}
          fallback={
            <EmptyState
              icon={<Check />}
              title="Working tree clean"
              description={
                branch()
                  ? `Nothing to commit on ${branch()}.`
                  : "Nothing to commit."
              }
              class="py-6"
            />
          }
        >
          <CommitBox
            staged={panel.files.staged() ?? 0}
            total={changes().length}
            capped={capped()}
            createCommit={(input) => panel.files.createCommit(input)}
            onCommitted={(short, subject) =>
              panel.toast(`Committed ${short} · ${subject}`)
            }
          />
        </Show>
      </Show>
      <div class="flex flex-col gap-1 px-1">
        <Show when={capped()}>
          <p class="px-2 py-1 text-xs text-muted-foreground">
            Showing the first 1,000 changes.
          </p>
        </Show>
        <Show when={staged().length > 0}>
          <ChangeSection
            title="Staged"
            count={staged().length}
            open={state.sections.open("staged")}
            onOpenChange={setSection("staged")}
            actions={
              <IconButton
                label={`Unstage all${shown()}`}
                size="xs"
                onClick={() => run(panel.files.unstage(all(staged())))}
              >
                <Minus />
              </IconButton>
            }
          >
            {rows(staged(), "staged")}
          </ChangeSection>
        </Show>
        <Show when={unstaged().length > 0}>
          <ChangeSection
            title="Changes"
            count={unstaged().length}
            open={state.sections.open("unstaged")}
            onOpenChange={setSection("unstaged")}
            actions={
              <>
                <Show when={discardable().length > 0}>
                  <IconButton
                    label={`Discard all${shown()} changes`}
                    size="xs"
                    onClick={() => {
                      const paths = all(discardable());
                      return run(
                        panel.files
                          .discard(paths)
                          .then(() =>
                            panel.toast(
                              paths.length === 1 && paths[0]
                                ? `Discarded changes to ${fileName(paths[0])}`
                                : `Discarded ${paths.length} changes`,
                            ),
                          ),
                      );
                    }}
                  >
                    <Undo2 />
                  </IconButton>
                </Show>
                <IconButton
                  label={`Stage all${shown()}`}
                  size="xs"
                  onClick={() => run(panel.files.stage(all(unstaged())))}
                >
                  <Plus />
                </IconButton>
              </>
            }
          >
            {rows(unstaged(), "unstaged")}
          </ChangeSection>
        </Show>
        <ChangeSection
          title="Commits"
          count=""
          open={state.sections.open("commits")}
          onOpenChange={setSection("commits")}
        >
          <CommitTimeline />
        </ChangeSection>
      </div>
    </div>
  );
}

/** No changes to list yet: the folder still loading, or why it can't be read, never a clean tree. */
function Unread(props: { error: string; retry: () => void }) {
  return (
    <Show
      when={props.error}
      fallback={
        <p
          role="status"
          class="px-3 py-6 text-center text-xs text-muted-foreground"
        >
          Loading changes…
        </p>
      }
    >
      <div
        role="alert"
        class="flex flex-col items-center gap-2 px-3 py-6 text-center text-xs text-muted-foreground"
      >
        {props.error}
        <Button size="xs" onClick={() => props.retry()}>
          Try again
        </Button>
      </div>
    </Show>
  );
}
