import { lazy, Suspense, type RefObject } from "react";
import { isFilesView, usePanel } from "@/lib/panel";
import { Sparkles } from "lucide-react";
import type { Workspace } from "@/features/conversations/use-workspace";
import type { OverlayBinding } from "@/lib/overlay";
import { Composer } from "@/components/composer";
import { ProjectPicker } from "@/components/project-picker";
import { WorktreeChoice } from "@/components/worktree-choice";
import { CommentsProvider } from "@/features/files/comments-context";

const FilesPanel = lazy(() => import("@/features/files/files-panel"));

export function NewConversationPage({
  ws,
  composerRef,
  onConnect,
  picker: pickerState,
  onAddProject,
}: {
  ws: Workspace;
  onConnect: () => void;
  composerRef: RefObject<HTMLTextAreaElement | null>;
  picker: OverlayBinding;
  onAddProject: () => void;
}) {
  const { panel } = usePanel();
  const picker = (
    <ProjectPicker
      {...pickerState}
      projects={ws.projects.projects}
      current={ws.project}
      onSelect={ws.setProject}
      onAdd={onAddProject}
      onRename={ws.projects.renameProject}
      onRemove={ws.projects.removeProject}
    />
  );
  const page = (
    <div className="flex min-h-0 flex-1">
      <div className="safe-bottom flex min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-3">
        <div className="mx-auto my-auto flex w-full max-w-2xl flex-col gap-6 py-8">
          <div className="flex flex-col items-center gap-3 text-center">
            <div className="grid size-11 place-items-center rounded-[13px] border bg-muted text-muted-foreground">
              <Sparkles className="size-[21px]" />
            </div>
            <h1 className="text-2xl font-medium tracking-tight md:text-3xl">
              {ws.project ? (
                <>What should we build in {picker}?</>
              ) : (
                "What should we build?"
              )}
            </h1>
            <div className="flex flex-col items-center gap-1 text-sm text-muted-foreground">
              {ws.project ? (
                <span>
                  Or{" "}
                  <button
                    type="button"
                    className="cursor-pointer underline underline-offset-4"
                    onClick={() => ws.setProject(null)}
                  >
                    start without a project
                  </button>
                </span>
              ) : (
                <>No project attached. {picker}</>
              )}
            </div>
          </div>
          <Composer
            key={ws.composerKey}
            active={ws.active}
            choice={ws.choice}
            projectId={ws.projectId}
            disabledReason={ws.disabledReason}
            send={ws.send}
            inputRef={composerRef}
            onConnect={onConnect}
            source={ws.source}
            resources={ws.resources}
            footerStart={
              <WorktreeChoice key={ws.projectId} worktree={ws.worktree} />
            }
            newWorktreeBase={
              ws.worktree.enabled ? ws.worktree.base || "its base" : undefined
            }
          />
        </div>
      </div>
      {ws.preview && panel && isFilesView(panel) && (
        <Suspense fallback={null}>
          <FilesPanel key={ws.preview.id} panel={panel} />
        </Suspense>
      )}
    </div>
  );
  // A preview's comments, in page memory, for the project the panel shows.
  return (
    <CommentsProvider
      source={ws.preview ? { kind: "project", id: ws.preview.id } : null}
    >
      {page}
    </CommentsProvider>
  );
}
