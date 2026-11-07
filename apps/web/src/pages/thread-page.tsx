import type { RefObject } from "react";
import type { Workspace } from "@/features/workspace/use-workspace";
import { Composer } from "@/components/composer";
import { ThreadView } from "@/components/thread-view";
import { NotFound } from "@/pages/not-found";

export function ThreadPage({
  ws,
  composerRef,
  onConnect,
}: {
  ws: Workspace;
  onConnect: () => void;
  composerRef: RefObject<HTMLTextAreaElement | null>;
}) {
  // The URL names a thread; until the store loads we can't tell if it exists.
  if (!ws.thread) {
    return ws.loaded ? (
      <NotFound message="This thread doesn't exist or was deleted." />
    ) : (
      <div className="flex-1" aria-busy="true" />
    );
  }
  return (
    <>
      <div className="min-h-0 flex-1">
        <ThreadView thread={ws.thread} projectPath={ws.project?.path} />
      </div>
      <div className="safe-bottom mx-auto flex w-full max-w-3xl shrink-0 flex-col gap-3 px-3 pt-3 md:px-8">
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
