import { type ReactNode, useEffect, useState } from "react";
import { ArrowLeft, X } from "lucide-react";
import { cn } from "cn";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { useSidebar } from "@/components/ui/sidebar";
import { useIsMobile } from "@/hooks/use-mobile";
import { useConversationFiles, useWatchFolder } from "./use-conversation-files";
import { type Panel, parentOf, usePanel } from "./panel";
import { PierreProvider } from "./pierre";
import { ChangesView, Failed, LoadingFiles } from "./changes";
import AllFiles from "./file-tree";
import FileView from "./file-view";
import DiffView from "./diff-view";
import CommitView from "./commit-view";
const WIDTH_KEY = "alex.files.width";
const clamp = (value: number) =>
  Math.max(320, Math.min(value, window.innerWidth * 0.7));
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
function title(panel: Panel) {
  if (panel.path) return panel.path;
  if (panel.view === "commit") return `Commit ${panel.hash.slice(0, 7)}`;
  return panel.view === "files" ? "Files" : "Changes";
}
export default function FilesPanel({
  id,
  panel,
}: {
  id: string;
  panel: Panel;
}) {
  // Watching while the panel is open shows edits made outside the agent's tool rounds.
  useWatchFolder(id);
  const data = useConversationFiles();
  const { leave } = usePanel();
  const mobile = useIsMobile();
  const { setOpen } = useSidebar();
  useEffect(() => {
    // At tablet widths, make room for chat plus files instead of squeezing chat behind the sidebar.
    if (!mobile && window.innerWidth < 1024) setOpen(false);
  }, [mobile, setOpen]);
  const [width, setWidth] = useState<number | undefined>(() => {
    try {
      const saved = Number(localStorage.getItem(WIDTH_KEY));
      return saved > 0 ? clamp(saved) : undefined;
    } catch {
      return undefined;
    }
  });
  const shownWidth =
    width === undefined ? window.innerWidth * 0.45 : clamp(width);
  function resize(value: number) {
    const next = clamp(value);
    setWidth(next);
    try {
      localStorage.setItem(WIDTH_KEY, String(next));
    } catch {
      /* Session-only sizing. */
    }
  }
  const up = parentOf(panel);
  return (
    <aside
      aria-label={panel.view === "files" ? "Files" : "Changes"}
      className="safe-top safe-bottom fixed inset-0 z-40 flex min-h-0 flex-col overscroll-contain border-s bg-background max-md:w-full! max-md:max-w-none! md:relative md:inset-auto md:z-auto md:shrink-0 md:min-w-80 md:pt-0"
      style={{ width: width ?? "45vw", maxWidth: "70vw" }}
    >
      <Separator
        orientation="vertical"
        aria-label="Resize files panel"
        aria-orientation="vertical"
        aria-valuenow={Math.round(shownWidth)}
        aria-valuemin={320}
        aria-valuemax={Math.round(window.innerWidth * 0.7)}
        tabIndex={0}
        className="absolute inset-y-0 -start-1 hidden cursor-col-resize touch-none opacity-0 hover:opacity-100 focus-visible:opacity-100 data-vertical:w-2 md:block"
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            resize(shownWidth + (e.key === "ArrowLeft" ? 24 : -24));
          }
        }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId))
            resize(window.innerWidth - e.clientX);
        }}
      />
      <div className="flex min-h-14 shrink-0 items-center gap-2 border-b px-3">
        <Button
          variant="ghost"
          className="min-h-11 min-w-11"
          aria-label={up ? "Back" : "Close"}
          onClick={() => leave(up)}
        >
          {mobile || up ? <ArrowLeft /> : <X />}
        </Button>
        <h2
          className="min-w-0 flex-1 truncate text-left text-sm font-medium"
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
            <X />
          </Button>
        )}
      </div>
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
                      key={`${panel.view === "commit" ? panel.hash : ""}:${panel.path}`}
                      path={panel.path}
                      {...(panel.view === "commit"
                        ? { commit: panel.hash }
                        : {})}
                    />
                  </Layer>
                )}
              </>
            )}
          </PierreProvider>
        )}
      </div>
    </aside>
  );
}
