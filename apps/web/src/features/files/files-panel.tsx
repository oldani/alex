import type { ReactNode } from "react";
import { ArrowLeft, X } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { SidePanel } from "@/components/side-panel";
import { useIsMobile } from "@/hooks/use-mobile";
import { useConversationFiles, useWatchFolder } from "./use-conversation-files";
import { type FilesView, parentOf, usePanel } from "@/lib/panel";
import { PierreProvider } from "./pierre";
import { ChangesView, Failed, LoadingFiles } from "./changes";
import AllFiles from "./file-tree";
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
export default function FilesPanel({
  id,
  panel,
}: {
  id: string;
  panel: FilesView;
}) {
  // Watching while the panel is open shows edits made outside the agent's tool rounds.
  useWatchFolder(id);
  const data = useConversationFiles();
  const { leave } = usePanel();
  const mobile = useIsMobile();
  const up = parentOf(panel);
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
                    key={`${panel.view === "commit" ? panel.hash : ""}:${panel.path}`}
                    path={panel.path}
                    {...(panel.view === "commit" ? { commit: panel.hash } : {})}
                  />
                </Layer>
              )}
            </>
          )}
        </PierreProvider>
      )}
    </SidePanel>
  );
}
