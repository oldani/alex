import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useState,
} from "react";
import { live } from "@alex/app/v1";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import type { ReviewComment } from "@plugins/chat/contract";
import {
  type Replica,
  useReplicaState,
} from "@/features/conversations/use-conversation";
import { errorMessage } from "@/lib/api";
import { useOptimisticCall } from "@/lib/optimistic";
import {
  previewComments,
  setPreviewComments,
  usePreviewComments,
} from "./preview-comments";

/** Whose comments: a conversation's, stored in its worker, or a project preview's, kept in the page. */
export type CommentsSource =
  | { kind: "conversation"; replica: Replica | undefined }
  | { kind: "project"; id: string };
type Edit =
  | { kind: "add"; comment: ReviewComment }
  | { kind: "update"; id: string; text: string }
  | { kind: "remove"; id: string };
export type Comments = {
  comments: readonly ReviewComment[];
  /** Why the last change failed; it rolled back. */
  error: string;
  add: (comment: ReviewComment) => void;
  update: (id: string, text: string) => void;
  remove: (id: string) => void;
};
const empty: readonly ReviewComment[] = [];
function apply(
  comments: readonly ReviewComment[],
  edit: Edit,
): readonly ReviewComment[] {
  switch (edit.kind) {
    case "add":
      return [
        ...comments.filter((c) => c.id !== edit.comment.id),
        edit.comment,
      ];
    case "update":
      return comments.map((c) =>
        c.id === edit.id ? { ...c, text: edit.text } : c,
      );
    case "remove":
      return comments.filter((c) => c.id !== edit.id);
  }
}
const Context = createContext<Comments | null>(null);
/**
 * The comments of `source` for the components inside: a conversation's change at once and roll back if their call
 * fails; a preview's change in page memory. `null`: no comments. One component for every source, so a change of
 * source never remounts the page inside.
 */
export function CommentsProvider({
  source,
  children,
}: {
  source: CommentsSource | null;
  children: ReactNode;
}) {
  const replica = source?.kind === "conversation" ? source.replica : undefined;
  const project = source?.kind === "project" ? source.id : "";
  const saved = useReplicaState(replica, (s) => s.comments?.comments) ?? empty;
  const preview = usePreviewComments(project);
  const [error, setError] = useState("");
  const fail = useCallback((e: unknown) => setError(errorMessage(e)), []);
  const [comments, guess] = useOptimisticCall(saved, apply, fail);
  const kind = source?.kind;
  const value = useMemo((): Comments | null => {
    if (kind === "project") {
      const change = (edit: Edit) =>
        setPreviewComments(project, apply(previewComments(project), edit));
      return {
        comments: preview,
        error: "",
        add: (comment) => change({ kind: "add", comment }),
        update: (id, text) => change({ kind: "update", id, text }),
        remove: (id) => change({ kind: "remove", id }),
      };
    }
    if (kind !== "conversation") return null;
    const chat = () => {
      const held = live(replica?.chat);
      if (!held) throw new Error("Conversation is not connected");
      return held;
    };
    const run = (edit: Edit, call: () => Promise<unknown>) => {
      setError("");
      guess(edit, call);
    };
    return {
      comments,
      error,
      add: (comment) =>
        run({ kind: "add", comment }, () => chat().addComment(comment, ctx)),
      update: (id, text) =>
        run({ kind: "update", id, text }, () =>
          chat().updateComment({ id, text }, ctx),
        ),
      remove: (id) =>
        run({ kind: "remove", id }, () => chat().removeComment({ id }, ctx)),
    };
  }, [kind, project, preview, comments, error, guess, replica]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
/** The comments of the conversation or preview around this component; `null` outside a provider. */
export const useComments = () => useContext(Context);
