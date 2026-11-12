import { useEffect, useRef, useSyncExternalStore } from "react";
import { PluginError } from "@earendil-works/chord";
import { useLocation } from "wouter";
import { connectionSnapshot, subscribeConnection } from "@/lib/chord";
import { errorMessage } from "@/lib/api";
import { createConversation } from "@/features/conversations/commands";
import { conversationStarts } from "./conversation-start";
import { outboxOf, refused } from "./outbox";
import { NEW_DRAFT, restoreComposerText } from "./composer-text";

/** Creates queued new conversations while the page is connected; a refused one goes back to the new-chat page. */
export function useConversationStarts(onError: (message: string) => void) {
  const [location, navigate] = useLocation();
  const connection = useSyncExternalStore(
    subscribeConnection,
    connectionSnapshot,
  );
  const latest = useRef({ location, navigate, onError });
  latest.current = { location, navigate, onError };
  const connected = connection.kind === "connected";
  useEffect(() => {
    if (!connected) {
      conversationStarts.connect(undefined);
      return;
    }
    conversationStarts.connect({
      async create(start) {
        const { submissionId } = await createConversation({
          id: start.id,
          projectId: start.projectId,
          model: start.model,
          thinking: start.thinking,
          content: start.message.text,
          requestId: start.message.id,
        });
        // Shown until the transcript shows it; later messages already wait in this outbox.
        outboxOf(start.id).add({
          ...start.message,
          sent: { submissionId, after: 0 },
        });
        return { submissionId };
      },
      refused: (error) =>
        refused(error) ||
        (error instanceof PluginError && error.code === "project_missing"),
      restore(start, error) {
        restoreComposerText(NEW_DRAFT, [start.message.text]);
        const { location, navigate, onError } = latest.current;
        if (location === `/c/${start.id}`)
          navigate(
            `/?project=${encodeURIComponent(start.projectId ?? "none")}`,
          );
        onError(errorMessage(error));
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
