import {
  createContext,
  useCallback,
  useContext,
  useState,
  useEffect,
  type ReactNode,
} from "react";
import type { ReviewComment } from "@plugins/chat/contract";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import type { ActiveConversation } from "@/features/conversations/use-active-conversation";
import { useReplicaState } from "@/features/conversations/use-conversation";
import { useOptimisticCall } from "@/lib/optimistic";
import { errorMessage } from "@/lib/api";
import type { ConversationFilesState } from "./use-conversation-files";
import { outdated } from "./review";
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
function useComments(
  active: ActiveConversation,
  files: ConversationFilesState,
) {
  const saved =
    useReplicaState(active.replica, (s) => s.draft?.comments) ?? empty;
  const [error, setError] = useState("");
  const fail = useCallback((e: unknown) => setError(errorMessage(e)), []);
  const [comments, guess, pending] = useOptimisticCall(saved, apply, fail);
  const [outdatedIds, setOutdatedIds] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const check = JSON.stringify({ comments, revision: files.revision });
  useEffect(() => {
    let current = true;
    const input: { comments: ReviewComment[] } = JSON.parse(check);
    const unique = [...new Set(input.comments.map((c) => c.path))];
    void (async () => {
      const texts = new Map<
        string,
        { old: string | undefined; new: string | undefined }
      >();
      for (const path of unique) {
        if (!current) return;
        const oldNeeded = input.comments.some(
          (c) => c.path === path && c.side === "deletions",
        );
        const [read, diff] = await Promise.allSettled([
          files.read(path),
          oldNeeded
            ? files.diff(path, { kind: "conversation" })
            : Promise.resolve(undefined),
        ]);
        texts.set(path, {
          new:
            read.status === "fulfilled" && read.value.kind === "text"
              ? read.value.text
              : undefined,
          old:
            diff.status === "fulfilled" && diff.value?.old.kind === "text"
              ? diff.value.old.text
              : undefined,
        });
      }
      if (current)
        setOutdatedIds(
          new Set(
            input.comments
              .filter((c) =>
                outdated(
                  c,
                  c.side === "deletions"
                    ? texts.get(c.path)?.old
                    : texts.get(c.path)?.new,
                ),
              )
              .map((c) => c.id),
          ),
        );
    })().catch(() => {});
    return () => {
      current = false;
    };
  }, [check, files.read, files.diff]);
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
    outdatedIds,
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
  files,
  children,
}: {
  active: ActiveConversation;
  files: ConversationFilesState;
  children: ReactNode;
}) {
  const review = useComments(active, files);
  return (
    <ReviewContext.Provider value={review}>{children}</ReviewContext.Provider>
  );
}
export const useReview = () => useContext(ReviewContext);
