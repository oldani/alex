import { useEffect, useRef, useSyncExternalStore } from "react";
import { PluginError } from "@earendil-works/chord";
import { useLocation } from "wouter";
import { connectionSnapshot, subscribeConnection } from "@/lib/chord";
import { errorMessage } from "@/lib/api";
import { createConversation } from "@/features/conversations/commands";
import { startReview } from "@/features/reviews/commands";
import { openReview } from "@/features/reviews/review-store";
import { splitReviewPrompt } from "@/features/reviews/review-text";
import { conversationStarts } from "./conversation-start";
import { outboxOf, refused } from "./outbox";
import { NEW_DRAFT, restoreComposerText } from "./composer-text";

/** Creates queued new conversations while the page is connected; a refused one goes back to the new-chat page. */
/** Refusals about the worktree a new conversation asked for: shown beside its git branch field. */
const WORKTREE_CODES = new Set([
  "branch_exists",
  "branch_invalid",
  "branch_not_found",
  "worktree_failed",
  "not_git",
]);
export const worktreeRefusal = (error: unknown) =>
  error instanceof PluginError && WORKTREE_CODES.has(error.code);
/** Refusals of a review's start: what it reviews or where it works is gone. */
const REVIEW_CODES = new Set([
  "commit_not_found",
  "conversation_not_found",
  "nothing_to_review",
  "worktree_removed",
]);

export function useConversationStarts(
  onError: (message: string) => void,
  /** A refused start that asked for a worktree: its fields, and the refusal when it was about the worktree. */
  onWorktree: (
    worktree: { base: string; branch: string },
    error: string,
  ) => void,
) {
  const [location, navigate] = useLocation();
  const connection = useSyncExternalStore(
    subscribeConnection,
    connectionSnapshot,
  );
  const latest = useRef({ location, navigate, onError, onWorktree });
  latest.current = { location, navigate, onError, onWorktree };
  const connected = connection.kind === "connected";
  useEffect(() => {
    if (!connected) {
      conversationStarts.connect(undefined);
      return;
    }
    conversationStarts.connect({
      async create(start) {
        const { submissionId } = start.review
          ? await startReview({
              id: start.id,
              requestId: start.message.id,
              parent: start.review.parent,
              target: start.review.target,
              content: start.message.text,
              model: start.model,
              thinking: start.thinking,
            })
          : await createConversation({
              id: start.id,
              projectId: start.projectId,
              model: start.model,
              thinking: start.thinking,
              content: start.message.text,
              requestId: start.message.id,
              ...(start.worktree ? { worktree: start.worktree } : {}),
            });
        // Shown until the transcript shows it; later messages already wait in this outbox.
        outboxOf(start.id).add({
          ...start.message,
          sent: { submissionId },
        });
        return { submissionId };
      },
      refused: (error) =>
        refused(error) ||
        (error instanceof PluginError &&
          (error.code === "project_missing" || REVIEW_CODES.has(error.code))) ||
        worktreeRefusal(error),
      restore(start, error) {
        if (start.review) {
          // Back to the reviewed conversation, with the dialog open again and the refusal in it.
          const { location, navigate } = latest.current;
          if (location === `/c/${start.id}`)
            navigate(`/c/${start.review.parent}`);
          openReview({
            parent: start.review.parent,
            instructions:
              splitReviewPrompt(start.message.text)?.instructions ?? "",
            error: errorMessage(error),
          });
          return;
        }
        restoreComposerText(NEW_DRAFT, [start.message.text]);
        const { location, navigate, onError, onWorktree } = latest.current;
        if (location === `/c/${start.id}`)
          navigate(
            `/?project=${encodeURIComponent(start.projectId ?? "none")}${start.worktree ? "&worktree=1" : ""}`,
          );
        const refusedWorktree = !!start.worktree && worktreeRefusal(error);
        if (start.worktree)
          onWorktree(
            start.worktree,
            refusedWorktree ? errorMessage(error) : "",
          );
        if (!refusedWorktree) onError(errorMessage(error));
      },
    });
    return () => conversationStarts.connect(undefined);
  }, [connected]);
}

/** The pending start of conversation `id`, while its create runs. */
export function useConversationStart(id: string | undefined) {
  return useSyncExternalStore(conversationStarts.subscribe, () =>
    conversationStarts.find(id),
  );
}
