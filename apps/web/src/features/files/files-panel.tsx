import { errorMessage } from "@/lib/api";
import { type ReactNode, useEffect, useState } from "react";
import { ArrowLeft, Minus, Plus, Trash2, Undo2, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { SidePanel } from "@/components/side-panel";
import { useIsMobile } from "@/hooks/use-mobile";
import type { Stage } from "@plugins/files/contract";
import { useFolderFiles } from "./use-folder-files";
import { type FilesView, parentOf, usePanel } from "@/lib/panel";
import { PierreProvider } from "./pierre";
import { ActionError, ChangesView, Failed, LoadingFiles } from "./changes";
import AllFiles from "./file-tree";
import {
  DiscardDialog,
  type DiscardRequest,
  newFiles,
  useFolderWorking,
} from "./discard-dialog";
import FileView from "./file-view";
import DiffView from "./diff-view";
import CommitView from "./commit-view";
const WIDTH_KEY = "alex.files.width";
/**
 * One view stacked over the ones it was opened from. Those stay mounted, hidden but laid out, so going Back keeps
 * their open folders and scroll position.
 */
function Layer({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <div
      className={cn("absolute inset-0 bg-background", !active && "invisible")}
      inert={!active}
    >
      {children}
    </div>
  );
}
function title(panel: FilesView) {
  if (panel.path) return panel.path;
  if (panel.view === "commit") return `Commit ${panel.hash.slice(0, 7)}`;
  return panel.view === "files" ? "Files" : "Changes";
}
/** Stages or unstages the open diff's file; goes back once the file no longer has that part. */
function StageButton({
  path,
  stage,
  act,
  done,
}: {
  path: string;
  stage: Stage;
  act: (action: () => Promise<unknown>, after?: () => void) => void;
  done: () => void;
}) {
  const data = useFolderFiles();
  const staging = stage === "unstaged";
  return (
    <Button
      variant="ghost"
      className="min-h-11 min-w-11"
      aria-label={staging ? "Stage" : "Unstage"}
      title={staging ? "Stage" : "Unstage"}
      onClick={() =>
        act(
          () =>
            staging ? data.actions.stage([path]) : data.actions.unstage([path]),
          () => {
            const change = data.latestChanges().find((c) => c.path === path);
            if (!change?.[stage]) done();
          },
        )
      }
    >
      {staging ? <Plus className="size-4.5" /> : <Minus className="size-4.5" />}
    </Button>
  );
}
export default function FilesPanel({ panel }: { panel: FilesView }) {
  const data = useFolderFiles();
  const { leave } = usePanel();
  const mobile = useIsMobile();
  const up = parentOf(panel);
  const [failed, setFailed] = useState("");
  // A failure belongs to the view it happened in.
  const shown = JSON.stringify(panel);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new view clears the last one's failure.
  useEffect(() => setFailed(""), [shown]);
  /** Runs a header action, then goes to `after`; a failure stays on this view with its reason. */
  const act = (action: () => Promise<unknown>, after?: () => void) => {
    setFailed("");
    action().then(after, (error) => setFailed(errorMessage(error)));
  };
  const path = panel.path;
  const [discarding, setDiscarding] = useState<DiscardRequest | null>(null);
  const working = useFolderWorking(data.conversation);
  return (
    <SidePanel
      label={panel.view === "files" ? "Files" : "Changes"}
      widthKey={WIDTH_KEY}
      header={
        <>
          <Button
            variant="ghost"
            className="min-h-11 min-w-11"
            aria-label={up ? "Back" : "Close"}
            onClick={() => leave(up)}
          >
            {mobile || up ? (
              <ArrowLeft className="size-4.5" />
            ) : (
              <X className="size-4.5" />
            )}
          </Button>
          <h2
            className="min-w-0 flex-1 truncate text-left text-base font-medium"
            title={title(panel)}
            dir={panel.path ? "rtl" : undefined}
          >
            {/* The bidi isolate keeps a path's punctuation in order while truncating from the start. */}
            <bdi>{title(panel)}</bdi>
          </h2>
          {panel.view === "files" && path && (
            <Button
              variant="ghost"
              className="min-h-11 min-w-11"
              aria-label="Delete file"
              title="Delete file"
              onClick={() =>
                act(
                  () => data.actions.remove(path),
                  () => leave({ view: "files" }),
                )
              }
            >
              <Trash2 className="size-4.5" />
            </Button>
          )}
          {panel.view === "changes" &&
            path &&
            panel.stage === "unstaged" &&
            data.changes.find((c) => c.path === path)?.status !==
              "conflicted" && (
              <Button
                variant="ghost"
                className="min-h-11 min-w-11"
                aria-label="Discard changes"
                title="Discard changes"
                onClick={() =>
                  setDiscarding({ paths: [path], scope: "unstaged" })
                }
              >
                <Undo2 className="size-4.5" />
              </Button>
            )}
          {panel.view === "changes" && path && panel.stage && (
            <StageButton
              path={path}
              stage={panel.stage}
              act={act}
              done={() => leave({ view: "changes" })}
            />
          )}
          {up && (
            <Button
              variant="ghost"
              className="min-h-11 min-w-11"
              aria-label="Close"
              onClick={() => leave(null)}
            >
              <X className="size-4.5" />
            </Button>
          )}
        </>
      }
    >
      <div className="flex h-full min-h-0 flex-col">
        {failed && <ActionError error={failed} dismiss={() => setFailed("")} />}
        <div className="relative min-h-0 flex-1">
          {data.error ? (
            <Failed error={data.error} retry={data.retry} />
          ) : !data.ready ? (
            <LoadingFiles />
          ) : (
            <PierreProvider>
              {panel.view === "files" ? (
                <>
                  <Layer active={!panel.path}>
                    <AllFiles />
                  </Layer>
                  {panel.path && (
                    <Layer active>
                      <FileView key={panel.path} path={panel.path} />
                    </Layer>
                  )}
                </>
              ) : (
                <>
                  <Layer active={panel.view === "changes" && !panel.path}>
                    <ChangesView />
                  </Layer>
                  {panel.view === "commit" && (
                    <Layer active={!panel.path}>
                      <CommitView key={panel.hash} hash={panel.hash} />
                    </Layer>
                  )}
                  {panel.path && (
                    <Layer active>
                      <DiffView
                        key={`${panel.view === "commit" ? panel.hash : (panel.stage ?? "")}:${panel.path}`}
                        path={panel.path}
                        {...(panel.view === "commit"
                          ? { commit: panel.hash }
                          : panel.stage
                            ? { stage: panel.stage }
                            : {})}
                      />
                    </Layer>
                  )}
                </>
              )}
            </PierreProvider>
          )}
        </div>
      </div>
      <DiscardDialog
        request={discarding}
        deleted={discarding ? newFiles(data.changes, discarding) : 0}
        working={working}
        discard={({ paths, scope }) =>
          data.actions.discard(paths, scope).then(() => {
            leave({ view: "changes" });
          })
        }
        onClose={() => setDiscarding(null)}
      />
    </SidePanel>
  );
}
