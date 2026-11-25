import { useState } from "react";
import type { WorkingChange } from "@plugins/files/contract";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Spinner } from "@/components/ui/spinner";
import { errorMessage } from "@/lib/api";
import {
  useConversationReview,
  useConversationReviews,
  useWorkingConversations,
} from "@/features/reviews/use-reviews";

/** What the owner asked to discard. `all`: staged changes too. */
export type DiscardRequest = {
  paths: readonly string[];
  scope: "unstaged" | "all";
};
const basename = (path: string) => path.slice(path.lastIndexOf("/") + 1);
/** How many of the request's files exist only on disk or in the index, so discarding deletes them. */
export function newFiles(
  changes: readonly WorkingChange[],
  { paths, scope }: DiscardRequest,
) {
  const asked = new Set(paths);
  return changes.filter(
    (c) =>
      asked.has(c.path) &&
      (c.status === "untracked" || (scope === "all" && c.staged === "added")),
  ).length;
}
/** Whether an agent may be editing this folder: the conversation, its reviews, or the one it reviews. */
export function useFolderWorking(conversation: string | undefined) {
  const working = useWorkingConversations();
  const reviews = useConversationReviews(conversation);
  const reviewed = useConversationReview(conversation)?.parent;
  if (!conversation) return false;
  return [conversation, reviewed, ...(reviews ?? []).map((r) => r.id)].some(
    (id) => id !== undefined && working(id),
  );
}
/** Confirms a discard, which can't be undone. Cancel comes first, so it has the focus. */
export function DiscardDialog({
  request,
  deleted,
  working,
  discard,
  onClose,
}: {
  request: DiscardRequest | null;
  /** New files the discard deletes. */
  deleted: number;
  /** An agent works in this folder and may still edit these files. */
  working: boolean;
  discard: (request: DiscardRequest) => Promise<unknown>;
  onClose: () => void;
}) {
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState("");
  const count = request?.paths.length ?? 0;
  const close = () => {
    setFailed("");
    onClose();
  };
  return (
    <AlertDialog
      open={request !== null}
      onOpenChange={(open) => {
        if (!open && !pending) close();
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {count === 1
              ? `Discard changes to ${basename(request?.paths[0] ?? "")}?`
              : `Discard changes to ${count} files?`}
          </AlertDialogTitle>
          <AlertDialogDescription>
            This can't be undone.
            {deleted > 0 &&
              ` ${deleted === 1 ? "1 new file" : `${deleted} new files`} will be deleted.`}
            {working && " Alex is working and may still edit these files."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {failed && (
          <p role="alert" className="text-sm text-destructive">
            {failed}
          </p>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={pending}
            onClick={() => {
              if (!request) return;
              setPending(true);
              setFailed("");
              discard(request).then(
                () => {
                  setPending(false);
                  close();
                },
                (error) => {
                  setPending(false);
                  setFailed(errorMessage(error));
                },
              );
            }}
          >
            {pending && <Spinner data-icon="inline-start" />}
            Discard
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
