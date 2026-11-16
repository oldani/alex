import { lazy, Suspense, useEffect, useState } from "react";
import { useLocation } from "wouter";
import { ArrowLeft, X } from "lucide-react";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { useSidebar } from "@/components/ui/sidebar";
import { useIsMobile } from "@/hooks/use-mobile";
import { useConversationFiles } from "./use-conversation-files";
import {
  changesPath,
  commitPath,
  filesPath,
  type OpenPanelRoute,
} from "./routes";
import { ChangesView, Failed, LoadingFiles } from "./changes";
const AllFiles = lazy(() => import("./file-tree"));
const FileView = lazy(() => import("./file-view"));
const DiffView = lazy(() => import("./diff-view"));
const CommitView = lazy(() => import("./commit-view"));
const WIDTH_KEY = "alex.files.width";
const clamp = (value: number) =>
  Math.max(320, Math.min(value, window.innerWidth * 0.7));
/** One level up from `route`, or `undefined` at a top-level view. */
function parentPath(id: string, route: OpenPanelRoute) {
  if (route.view === "commit")
    return route.path ? commitPath(id, route.hash) : changesPath(id);
  if (!route.path) return undefined;
  return route.view === "files" ? filesPath(id) : changesPath(id);
}
function title(route: OpenPanelRoute) {
  if (route.path) return route.path;
  if (route.view === "commit") return `Commit ${route.hash.slice(0, 7)}`;
  return route.view === "files" ? "Files" : "Changes";
}
export default function FilesPanel({
  id,
  route,
}: {
  id: string;
  route: OpenPanelRoute;
}) {
  // Watching while the panel is open shows edits made outside the agent's tool rounds.
  const data = useConversationFiles(id, true);
  const [, navigate] = useLocation(),
    mobile = useIsMobile();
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
  const up = parentPath(id, route);
  return (
    <aside
      aria-label={route.view === "files" ? "Files" : "Changes"}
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
          aria-label={up ? "Back" : "Back to chat"}
          onClick={() => {
            if (up) navigate(up);
            else if (mobile && history.length > 1) history.back();
            else navigate(`/c/${encodeURIComponent(id)}`);
          }}
        >
          {mobile || up ? <ArrowLeft /> : <X />}
        </Button>
        <h2
          className="min-w-0 flex-1 truncate text-left text-sm font-medium"
          title={title(route)}
          dir={route.path ? "rtl" : undefined}
        >
          {/* The bidi isolate keeps a path's punctuation in order while truncating from the start. */}
          <bdi>{title(route)}</bdi>
        </h2>
        {up && (
          <Button
            variant="ghost"
            className="min-h-11 min-w-11"
            aria-label="Close"
            onClick={() => navigate(`/c/${encodeURIComponent(id)}`)}
          >
            <X />
          </Button>
        )}
      </div>
      <div className="min-h-0 flex-1">
        <Suspense fallback={<LoadingFiles />}>
          {data.error ? (
            <Failed error={data.error} retry={() => data.retry()} />
          ) : data.loading ? (
            <LoadingFiles />
          ) : route.view === "files" ? (
            route.path ? (
              <FileView key={route.path} path={route.path} data={data} />
            ) : (
              <AllFiles data={data} id={id} />
            )
          ) : route.view === "commit" ? (
            route.path ? (
              <DiffView
                key={`${route.hash}:${route.path}`}
                path={route.path}
                commit={route.hash}
                data={data}
              />
            ) : (
              <CommitView
                key={route.hash}
                hash={route.hash}
                data={data}
                id={id}
              />
            )
          ) : route.path ? (
            <DiffView key={route.path} path={route.path} data={data} />
          ) : (
            <ChangesView data={data} id={id} />
          )}
        </Suspense>
      </div>
    </aside>
  );
}
