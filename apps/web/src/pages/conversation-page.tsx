import type { RefObject } from "react";
import type { ConversationWorkspace } from "@/features/conversations/use-conversation-workspace";
import { Composer } from "@/components/composer";
import { ConversationView } from "@/components/conversation-view";
import { NotFound } from "@/pages/not-found";
import { Spinner } from "@/components/ui/spinner";
export function ConversationPage({
  ws,
  composerRef,
  onConnect,
  expandedTools,
  showThinking,
}: {
  ws: ConversationWorkspace;
  composerRef: RefObject<HTMLTextAreaElement | null>;
  onConnect: () => void;
  expandedTools: boolean;
  showThinking: boolean;
}) {
  if (ws.notFound)
    return (
      <NotFound message="This conversation doesn't exist or was deleted." />
    );
  if (!ws.conversation)
    return (
      <div role="status" className="flex flex-1 items-center justify-center">
        {ws.conversationLoading ? (
          <Spinner />
        ) : (
          "Unable to load this conversation."
        )}
      </div>
    );
  return (
    <>
      <div className="min-h-0 flex-1">
        <ConversationView
          key={ws.conversation.id}
          ws={ws}
          expandedTools={expandedTools}
          showThinking={showThinking}
        />
      </div>
      <div className="safe-bottom mx-auto flex max-h-[55dvh] w-full max-w-3xl shrink-0 flex-col gap-3 overflow-y-auto overscroll-contain px-3 pt-3 md:px-8">
        <Composer
          key={ws.composerKey}
          ws={ws}
          inputRef={composerRef}
          onConnect={onConnect}
        />
      </div>
    </>
  );
}
