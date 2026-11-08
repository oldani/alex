import type { RefObject } from "react";
import { Sparkles } from "lucide-react";
import type { Workspace } from "@/features/conversations/use-workspace";
import { removeProject, renameProject } from "@/features/projects/api";
import type { OverlayBinding } from "@/lib/overlay";
import { Composer } from "@/components/composer";
import { ProjectPicker } from "@/components/project-picker";

export function NewConversationPage({
  ws,
  composerRef,
  onConnect,
  onOpenSettings,
  picker: pickerState,
  onAddProject,
}: {
  ws: Workspace;
  onConnect: () => void;
  onOpenSettings: () => void;
  composerRef: RefObject<HTMLTextAreaElement | null>;
  picker: OverlayBinding;
  onAddProject: () => void;
}) {
  const picker = (
    <ProjectPicker
      {...pickerState}
      projects={ws.projects.projects}
      current={ws.project}
      onSelect={ws.setProject}
      onAdd={onAddProject}
      onRename={renameProject}
      onRemove={removeProject}
    />
  );
  return (
    <div className="safe-bottom flex min-h-0 flex-1 overflow-y-auto overscroll-contain px-3">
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
          <div className="text-sm text-muted-foreground">
            {ws.project ? (
              <>
                Or{" "}
                <button
                  type="button"
                  className="cursor-pointer underline underline-offset-4"
                  onClick={() => ws.setProject(null)}
                >
                  start without a project
                </button>
              </>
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
          onNewChat={ws.newChat}
          onOpenSettings={onOpenSettings}
        />
      </div>
    </div>
  );
}
