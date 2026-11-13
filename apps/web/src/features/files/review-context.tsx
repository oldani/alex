import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from "react";
import type { ReviewComment } from "@plugins/chat/contract";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import type { ActiveConversation } from "@/features/conversations/use-active-conversation";
import { useReplicaState } from "@/features/conversations/use-conversation";
import { useOptimisticCall } from "@/lib/optimistic";
import { errorMessage } from "@/lib/api";
type Edit =
  | { kind: "add"; comment: ReviewComment }
  | { kind: "update"; id: string; text: string }
  | { kind: "remove"; id: string };
const empty: ReviewComment[] = [];
function apply(comments: ReviewComment[], edit: Edit) {
  switch (edit.kind) {
    case "add":
      return comments.some((c) => c.id === edit.comment.id)
        ? comments
        : [...comments, edit.comment];
    case "update":
      return comments.map((c) =>
        c.id === edit.id ? { ...c, text: edit.text } : c,
      );
    case "remove":
      return comments.filter((c) => c.id !== edit.id);
  }
}
function useComments(active: ActiveConversation) {
  const saved =
    useReplicaState(active.replica, (s) => s.draft?.comments) ?? empty;
  const [error, setError] = useState("");
  const fail = useCallback((e: unknown) => setError(errorMessage(e)), []);
  const [comments, guess, pending] = useOptimisticCall(saved, apply, fail);
  function current() {
    const chat = active.replica?.chat;
    if (chat?.variant !== "owner")
      throw new Error("Conversation is not connected");
    return chat;
  }
  return {
    comments: comments.filter((c) => !active.pendingCommentIds.has(c.id)),
    error,
    pending,
    add(comment: ReviewComment) {
      setError("");
      guess({ kind: "add", comment }, () => current().addComment(comment, ctx));
    },
    update(id: string, text: string) {
      setError("");
      guess({ kind: "update", id, text }, () =>
        current().updateComment({ id, text }, ctx),
      );
    },
    remove(id: string) {
      setError("");
      guess({ kind: "remove", id }, () => current().removeComment({ id }, ctx));
    },
  };
}
const ReviewContext = createContext<ReturnType<typeof useComments> | undefined>(
  undefined,
);
export function ReviewProvider({
  active,
  children,
}: {
  active: ActiveConversation;
  children: ReactNode;
}) {
  const review = useComments(active);
  return (
    <ReviewContext.Provider value={review}>{children}</ReviewContext.Provider>
  );
}
export const useReview = () => useContext(ReviewContext);
