import { lazy, Suspense, type RefObject } from "react";
import { isFilesView, usePanel } from "@/lib/panel";
const FilesPanel = lazy(() => import("@/features/files/files-panel"));
const ArtifactPanel = lazy(() => import("@/features/artifacts/artifact-panel"));
import type { Workspace } from "@/features/conversations/use-workspace";
import { Composer } from "@/components/composer";
import { ConversationView } from "@/components/conversation-view";
import { NotFound } from "@/pages/not-found";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { ReviewBar } from "@/features/reviews/review-bar";
import { ReviewDialog } from "@/features/reviews/review-dialog";
import { CommentsProvider } from "@/features/files/comments-context";
export function ConversationPage({
  ws,
  composerRef,
  onConnect,
  expandedTools,
  showThinking,
}: {
  ws: Workspace;
  composerRef: RefObject<HTMLTextAreaElement | null>;
  onConnect: () => void;
  expandedTools: boolean;
  showThinking: boolean;
}) {
  const { panel } = usePanel();
  const { active } = ws;
  if (active.notFound)
    return <NotFound message="Conversation deleted or not found." />;
  if (active.workerFailed)
    return (
      <div
        role="alert"
        className="flex flex-1 flex-col items-center justify-center gap-3"
      >
        <p>{active.error}</p>
        <Button onClick={() => void active.retry()}>Retry</Button>
      </div>
    );
  if (!active.conversation)
    return (
      <div role="status" className="flex flex-1 items-center justify-center">
        {active.loading ? <Spinner /> : "Unable to load this conversation."}
      </div>
    );
  return (
    // In a review conversation, comments go to the review.
    <CommentsProvider
      source={{ kind: "conversation", replica: active.replica }}
    >
      <div className="flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {ws.review && <ReviewBar review={ws.review} active={active} />}
          <div className="min-h-0 flex-1">
            <ConversationView
              key={active.conversation.id}
              active={active}
              expandedTools={expandedTools}
              showThinking={showThinking}
              resources={ws.resources}
            />
          </div>
          <div className="safe-bottom mx-auto flex max-h-[55dvh] w-full max-w-3xl shrink-0 flex-col gap-3 overflow-y-auto overscroll-contain px-3 pt-3 md:px-8">
            <Composer
              key={ws.composerKey}
              active={active}
              choice={ws.choice}
              disabledReason={ws.disabledReason}
              send={ws.send}
              inputRef={composerRef}
              onConnect={onConnect}
              source={ws.source}
              resources={ws.resources}
              gitBranch={ws.gitBranch}
            />
          </div>
        </div>
        <ReviewDialog ws={ws} />
        {panel && (
          <Suspense fallback={null}>
            {isFilesView(panel) ? (
              <FilesPanel panel={panel} />
            ) : (
              <ArtifactPanel panel={panel} />
            )}
          </Suspense>
        )}
      </div>
    </CommentsProvider>
  );
}
