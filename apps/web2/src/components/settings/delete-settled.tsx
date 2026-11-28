import { Trash2 } from "@lucide/solid";
import { createSignal, Show, useContext } from "solid-js";
import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button, buttonClass } from "@/components/ui/button";
import { errorText } from "@/lib/errors";
import { AppStateContext } from "@/state/app-state";
import { SettingRow } from "./row";

/** Deletes every settled conversation, across all projects, after asking. */
export function DeleteSettled() {
  const state = useContext(AppStateContext);
  const [result, setResult] = createSignal("");
  const [failed, setFailed] = createSignal("");
  const remove = async () => {
    setFailed("");
    setResult("");
    try {
      const { deleted } = await state.data.conversations.deleteSettled();
      setResult(
        deleted === 0
          ? "No settled conversations to delete."
          : `Deleted ${deleted} settled conversation${deleted === 1 ? "" : "s"}.`,
      );
    } catch (error) {
      setFailed(
        `Couldn't finish deleting; some may already be gone. ${errorText(error)}`,
      );
    }
  };
  return (
    <SettingRow
      label="Delete all settled conversations"
      description={
        <>
          Across every project. Their artifacts and scratch folders go too;
          project files and worktrees stay.
          <Show when={result() || failed()}>
            <span
              role={failed() ? "alert" : "status"}
              class={["block pt-1", failed() && "text-destructive"]}
            >
              {failed() || result()}
            </span>
          </Show>
        </>
      }
    >
      <AlertDialog>
        <AlertDialogTrigger
          class={[
            buttonClass({ variant: "ghost", size: "sm", iconSide: "start" }),
            "text-destructive",
          ]}
        >
          <Trash2 size={16} strokeWidth={2} absoluteStrokeWidth />
          Delete all settled
        </AlertDialogTrigger>
        <AlertDialogContent class="flex flex-col gap-3 text-sm">
          <AlertDialogTitle>Delete all settled conversations?</AlertDialogTitle>
          <AlertDialogDescription class="text-subtle-foreground">
            This permanently deletes settled conversations across all projects,
            with their artifacts and scratch folders. Project files and
            worktrees stay; remove worktrees in Settings › Worktrees.
          </AlertDialogDescription>
          <div class="mt-2 flex justify-end gap-2">
            <AlertDialogClose
              render={(closeProps) => (
                <Button {...closeProps} variant="ghost" />
              )}
            >
              Cancel
            </AlertDialogClose>
            <AlertDialogClose
              value="confirm"
              data-agent-confirm="Deletes every settled conversation"
              action={() => remove()}
              render={(closeProps) => (
                <Button {...closeProps} variant="primary" />
              )}
            >
              Delete all settled
            </AlertDialogClose>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </SettingRow>
  );
}
