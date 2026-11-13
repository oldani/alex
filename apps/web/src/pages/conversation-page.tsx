import { lazy, Suspense, type RefObject } from "react";
import { useLocation, useSearch } from "wouter";
import { parseFilesRoute } from "@/features/files/routes";
const FilesPanel = lazy(() => import("@/features/files/files-panel"));
import { ReviewProvider } from "@/features/files/review-context";
import { useConversationFiles } from "@/features/files/use-conversation-files";
import type { Workspace } from "@/features/conversations/use-workspace";
import { Composer } from "@/components/composer";
import { ConversationView } from "@/components/conversation-view";
import { NotFound } from "@/pages/not-found";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
type Props = {
  ws: Workspace;
  composerRef: RefObject<HTMLTextAreaElement | null>;
  onConnect: () => void;
  expandedTools: boolean;
  showThinking: boolean;
};
export function ConversationPage(props: Props) {
  return props.ws.active.id ? (
    <ConversationContent
      key={props.ws.active.id}
      {...props}
      id={props.ws.active.id}
    />
  ) : null;
}
function ConversationContent({
  ws,
  composerRef,
  onConnect,
  expandedTools,
  showThinking,
  id,
}: Props & { id: string }) {
  const files = useConversationFiles(id);
  const [location] = useLocation(),
    search = useSearch();
  const route = parseFilesRoute(`${location}${search ? `?${search}` : ""}`);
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
    <ReviewProvider active={active} files={files}>
      <div className="flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="min-h-0 flex-1">
            <ConversationView
              key={active.conversation.id}
              active={active}
              files={files}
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
              projectId={ws.projectId}
              disabledReason={ws.disabledReason}
              send={ws.send}
              inputRef={composerRef}
              onConnect={onConnect}
              source={ws.source}
              resources={ws.resources}
            />
          </div>
        </div>
        {route.panel && (
          <Suspense fallback={null}>
            <FilesPanel id={id} data={files} route={route} />
          </Suspense>
        )}
      </div>
    </ReviewProvider>
  );
}
