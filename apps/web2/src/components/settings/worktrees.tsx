import { GitFork } from "@lucide/solid";
import { PluginError } from "@earendil-works/chord";
import type { Worktree, WorktreeStatus } from "@plugins/worktrees/contract";
import {
  createMemo,
  createSignal,
  For,
  onSettled,
  Show,
  useContext,
} from "solid-js";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { errorText } from "@/lib/errors";
import { AppStateContext } from "@/state/app-state";
import { ErrorLine, SettingGroup } from "./row";

const plural = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

export function WorktreesSettings() {
  const state = useContext(AppStateContext);
  const { data } = state;
  const [removing, setRemoving] = createSignal<Worktree>();
  const groups = createMemo(() => {
    const projects = data.projects.projects() ?? [];
    const byProject = new Map<string, Worktree[]>();
    for (const worktree of data.worktrees.worktrees() ?? []) {
      if (worktree.state !== "ready") continue;
      const key = projects.some((p) => p.id === worktree.projectId)
        ? worktree.projectId
        : "";
      byProject.set(key, [...(byProject.get(key) ?? []), worktree]);
    }
    return [...byProject].map(([id, list]) => ({
      name: projects.find((p) => p.id === id)?.name ?? "Removed projects",
      list,
    }));
  });
  const title = (id: string) =>
    data.conversations.list()?.rows.find((row) => row.id === id)?.title;
  return (
    <>
      <SettingGroup description="Each conversation started in a new worktree has its own checkout and git branch. Alex never removes one on its own.">
        <Show when={groups().length === 0}>
          <p class="py-3 text-sm text-muted-foreground">No worktrees.</p>
        </Show>
      </SettingGroup>
      <For each={groups()} keyed={(group) => group.name}>
        {(group) => (
          <SettingGroup title={group().name}>
            <For each={group().list} keyed={(worktree) => worktree.id}>
              {(worktree) => (
                <div class="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 border-t border-border px-4 py-2.5 text-sm first:border-t-0">
                  <GitFork class="shrink-0 text-muted-foreground" />
                  <div class="flex min-w-24 flex-1 flex-col gap-0.5">
                    <span class="truncate">
                      {title(worktree().id) ?? "Conversation deleted"}
                    </span>
                    <span class="truncate font-mono text-xs text-subtle-foreground">
                      {worktree().branch} · {worktree().displayPath}
                    </span>
                  </div>
                  <Show when={worktree().missing}>
                    <Badge>Folder not found</Badge>
                  </Show>
                  <Button
                    aria-label={`Remove ${worktree().branch}`}
                    size="sm"
                    variant="ghost"
                    class="text-destructive"
                    onClick={() => setRemoving(worktree())}
                  >
                    Remove
                  </Button>
                </div>
              )}
            </For>
          </SettingGroup>
        )}
      </For>
      <Show when={removing()} keyed>
        {(worktree) => (
          <RemoveWorktree
            worktree={worktree}
            onClose={() => setRemoving(undefined)}
          />
        )}
      </Show>
    </>
  );
}

/**
 * Asks before removing a worktree, with what it would lose read first. The server refuses more than the owner
 * confirmed (`worktree_changed`), and the dialog asks again with the new numbers.
 */
function RemoveWorktree(props: { worktree: Worktree; onClose: () => void }) {
  const state = useContext(AppStateContext);
  const [status, setStatus] = createSignal<WorktreeStatus>();
  const [deleteBranch, setDeleteBranch] = createSignal<boolean>();
  const [error, setError] = createSignal("");
  const [changed, setChanged] = createSignal(false);
  onSettled(() => {
    void state.data.worktrees.status(props.worktree.id).then(
      (value) => setStatus(value),
      (failure: unknown) => setError(errorText(failure)),
    );
  });
  const deleting = () => deleteBranch() ?? status()?.uniqueCommits === 0;
  const moved = () => {
    const value = status();
    return !!value && value.head !== props.worktree.branch;
  };
  const confirm = async () => {
    const value = status();
    if (!value) return;
    setError("");
    try {
      await state.data.worktrees.remove({
        id: props.worktree.id,
        deleteBranch: deleting(),
        confirmed: {
          changes: value.changes,
          ignored: value.ignored,
          uniqueCommits: value.uniqueCommits,
        },
      });
      state.toaster(`Removed ${props.worktree.branch}`, { duration: 3000 });
    } catch (failure) {
      const code = failure instanceof PluginError ? failure.code : undefined;
      if (code === "worktree_changed" || code === "worktree_moved") {
        setStatus((failure as PluginError).details as WorktreeStatus);
        setChanged(code === "worktree_changed");
      } else if (code === "worktree_busy")
        setError("Stop the conversation first.");
      else setError(errorText(failure));
      throw failure;
    }
  };
  const destructive = () => {
    const value = status();
    return !!value && (value.changes > 0 || value.ignored > 0);
  };
  return (
    <AlertDialog
      defaultOpen
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
    >
      <AlertDialogContent class="flex flex-col gap-3 text-sm">
        <AlertDialogTitle>Remove worktree?</AlertDialogTitle>
        <AlertDialogDescription class="text-subtle-foreground">
          {`This deletes the folder ${props.worktree.displayPath}. The conversation stays, but it can't send messages any more.`}
        </AlertDialogDescription>
        <Show when={changed()}>
          <p role="alert">
            The worktree changed since you looked. Check the new numbers.
          </p>
        </Show>
        <Show
          when={status()}
          fallback={
            <Show when={!error()}>
              <p class="text-muted-foreground">Checking changes…</p>
            </Show>
          }
        >
          {(value) => (
            <Show
              when={!moved()}
              fallback={
                <p role="alert" class="text-destructive">
                  {`The worktree is ${value().head === null ? "on a detached HEAD" : `on git branch ${value().head}`}, not ${props.worktree.branch}. Switch it back before you remove it.`}
                </p>
              }
            >
              <Show when={value().changes > 0}>
                <p class="text-destructive">
                  {`${plural(value().changes, "uncommitted change")} will be lost.`}
                </p>
              </Show>
              <Show when={value().ignored > 0}>
                <p class="text-destructive">
                  {`${plural(value().ignored, "ignored file or folder", "ignored files or folders")}, such as .env or node_modules, will be deleted.`}
                </p>
              </Show>
              <label class="flex items-center gap-2">
                <Switch
                  aria-label={`Also delete branch ${props.worktree.branch}`}
                  checked={deleting()}
                  onCheckedChange={(checked) => setDeleteBranch(checked)}
                />
                <span>
                  Also delete branch{" "}
                  <span class="font-mono text-xs">{props.worktree.branch}</span>
                </span>
              </label>
              <Show when={deleting() && value().uniqueCommits > 0}>
                <p class="text-destructive">
                  {`${plural(value().uniqueCommits, "commit")} that no other branch has will be lost.`}
                </p>
              </Show>
            </Show>
          )}
        </Show>
        <ErrorLine>{error()}</ErrorLine>
        <div class="mt-2 flex justify-end gap-2">
          <AlertDialogClose
            render={(closeProps) => <Button {...closeProps} variant="ghost" />}
          >
            Cancel
          </AlertDialogClose>
          <AlertDialogClose
            value="confirm"
            action={() => confirm()}
            disabled={!status() || moved()}
            data-agent-confirm={`Deletes the folder ${props.worktree.displayPath}`}
            render={(closeProps) => (
              <Button {...closeProps} variant="primary" />
            )}
          >
            {destructive() ? "Discard changes and remove" : "Remove worktree"}
          </AlertDialogClose>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
