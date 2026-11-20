import { useState } from "react";
import { Trash2 } from "lucide-react";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { deleteSettledConversations } from "@/features/conversations/commands";

type State =
  | { kind: "closed"; deleted?: number }
  | { kind: "confirm" | "deleting" | "failed" };

const summary = (deleted: number) =>
  deleted === 0
    ? "No settled conversations to delete."
    : `Deleted ${deleted} settled conversation${deleted === 1 ? "" : "s"}.`;

export function DeleteSettledConversations() {
  const [state, setState] = useState<State>({ kind: "closed" });
  const deleting = state.kind === "deleting";
  const deleted = state.kind === "closed" ? state.deleted : undefined;
  async function confirm() {
    setState({ kind: "deleting" });
    try {
      const { deleted } = await deleteSettledConversations();
      setState({ kind: "closed", deleted });
    } catch {
      setState({ kind: "failed" });
    }
  }

  return (
    <AlertDialog
      open={state.kind !== "closed"}
      onOpenChange={(open) => {
        if (!deleting)
          setState(open ? { kind: "confirm" } : { kind: "closed" });
      }}
    >
      <AlertDialogTrigger
        render={
          <Button variant="ghost" size="sm" className="w-full justify-start" />
        }
      >
        <Trash2 className="size-4.5" data-icon="inline-start" />
        Delete all settled…
      </AlertDialogTrigger>
      <p role="status" className="px-2 text-xs text-muted-foreground">
        {deleted !== undefined && summary(deleted)}
      </p>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete all settled conversations?</AlertDialogTitle>
          <AlertDialogDescription>
            This permanently deletes settled conversations across all projects,
            even those hidden by filters. Their artifacts and scratch folders
            will be deleted. Project files will stay. Worktrees stay too. Remove
            them in Settings → Worktrees.
          </AlertDialogDescription>
        </AlertDialogHeader>
        {state.kind === "failed" && (
          <p role="alert" className="text-sm text-destructive">
            Couldn’t finish deleting. Some conversations may already be gone.
            Try again to delete the remaining settled conversations.
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={deleting}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={deleting}
            onClick={confirm}
          >
            {deleting
              ? "Deleting…"
              : state.kind === "failed"
                ? "Try again"
                : "Delete all settled"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
