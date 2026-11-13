import { lazy, Suspense, useEffect, useState } from "react";
import { useLocation } from "wouter";
import { ArrowLeft, X } from "lucide-react";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { useSidebar } from "@/components/ui/sidebar";
import { useIsMobile } from "@/hooks/use-mobile";
import { useConversationFiles } from "./use-conversation-files";
import { type FilesRoute, filesPath } from "./routes";
import { ChangeDiffs, LoadingFiles } from "./changes";
import { useReview } from "./review-context";
const AllFiles = lazy(() => import("./file-tree"));
const FileView = lazy(() => import("./file-view"));
const WIDTH_KEY = "alex.files.width";
const clamp = (value: number) =>
  Math.max(320, Math.min(value, window.innerWidth * 0.7));
export default function FilesPanel({
  id,
  route,
}: {
  id: string;
  route: Extract<FilesRoute, { panel: true }>;
}) {
  // Watching while the panel is open shows edits made outside the agent's tool rounds.
  const data = useConversationFiles(id, true);
  const [, navigate] = useLocation(),
    mobile = useIsMobile();
  const review = useReview();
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
  const tabPath = (tab: string) =>
    filesPath(id) + (tab === "all" ? "?tab=all" : "");
  const total = data.changes.reduce(
    (n, f) => ({
      additions: n.additions + f.additions,
      deletions: n.deletions + f.deletions,
    }),
    { additions: 0, deletions: 0 },
  );
  return (
    <aside
      aria-label="Project files"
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
          aria-label={route.path ? "Back to files" : "Back to chat"}
          onClick={() => {
            if (route.path) navigate(tabPath(route.tab));
            else if (mobile && history.length > 1) history.back();
            else navigate(`/c/${id}`);
          }}
        >
          {mobile || route.path ? <ArrowLeft /> : <X />}
        </Button>
        {route.path ? (
          <h2 className="min-w-0 truncate text-sm" title={route.path}>
            {route.path}
          </h2>
        ) : (
          <Tabs
            value={route.tab}
            onValueChange={(v) => navigate(tabPath(String(v)))}
          >
            <TabsList className="min-h-11">
              <TabsTrigger value="changes">Changes</TabsTrigger>
              <TabsTrigger value="all">All files</TabsTrigger>
            </TabsList>
          </Tabs>
        )}
        {route.path ? (
          <Button
            variant="ghost"
            className="ms-auto min-h-11 min-w-11"
            aria-label="Close files"
            onClick={() => navigate(`/c/${id}`)}
          >
            <X />
          </Button>
        ) : (
          route.tab === "changes" && (
            <span className="ms-auto text-xs text-muted-foreground">
              {data.changes.length} files +{total.additions} −{total.deletions}
            </span>
          )
        )}
      </div>
      {review?.error && (
        <p role="alert" className="p-3 text-sm text-destructive">
          {review.error}
        </p>
      )}
      <div className="min-h-0 flex-1">
        <Suspense fallback={<LoadingFiles />}>
          {data.error ? (
            <div role="alert" className="p-4">
              <p>{data.error}</p>
              <Button variant="outline" onClick={data.retry}>
                Try again
              </Button>
            </div>
          ) : route.path ? (
            <FileView
              key={route.path}
              path={route.path}
              data={data}
              {...(route.line ? { line: route.line } : {})}
            />
          ) : route.tab === "all" ? (
            <AllFiles data={data} id={id} />
          ) : data.loading ? (
            <LoadingFiles />
          ) : !data.repo ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>Change tracking needs a git repository.</EmptyTitle>
              </EmptyHeader>
            </Empty>
          ) : (
            <ChangeDiffs data={data} id={id} />
          )}
        </Suspense>
      </div>
      {!!review?.comments.length && (
        <div className="shrink-0 border-t bg-background p-2">
          <Button
            className="min-h-11 w-full"
            variant="outline"
            onClick={() => navigate(`/c/${id}`)}
          >
            Comments ({review.comments.length}) · Back to chat
          </Button>
        </div>
      )}
    </aside>
  );
}
