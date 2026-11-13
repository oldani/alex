import { lazy, Suspense, useEffect, useState, useCallback } from "react";
import { useLocation } from "wouter";
import { ArrowLeft, X } from "lucide-react";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Empty, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { useSidebar } from "@/components/ui/sidebar";
import { useIsMobile } from "@/hooks/use-mobile";
import type { FileChange } from "@plugins/files/contract";
import type { ConversationFilesState } from "./use-conversation-files";
import { type FilesRoute, filesPath, viewQuery } from "./routes";
import { ChangeDiffs, LoadingFiles } from "./changes";
import { useReview } from "./review-context";
import { useWideDiff } from "./media";
const AllFiles = lazy(() => import("./file-tree"));
const FileView = lazy(() => import("./file-view"));
const clamp = (value: number) =>
  Math.max(320, Math.min(value, window.innerWidth * 0.7));
export default function FilesPanel({
  id,
  data,
  route,
}: {
  id: string;
  data: ConversationFilesState;
  route: Extract<FilesRoute, { panel: true }>;
}) {
  const [, navigate] = useLocation(),
    mobile = useIsMobile();
  const wide = useWideDiff();
  const review = useReview();
  const { setOpen } = useSidebar();
  useEffect(() => {
    // At tablet widths, make room for chat plus files instead of squeezing chat behind the sidebar.
    if (!mobile && window.innerWidth < 1024) setOpen(false);
  }, [mobile, setOpen]);
  const [width, setWidth] = useState<number | undefined>(() => {
    try {
      const saved = Number(localStorage.getItem("alex.files.width"));
      return saved > 0 ? clamp(saved) : undefined;
    } catch {
      return undefined;
    }
  });
  const shownWidth =
    width === undefined ? window.innerWidth * 0.45 : clamp(width);
  const [turn, setTurn] = useState(""),
    [split, setSplit] = useState(false);
  const turns = [...new Set(data.steps.map((s) => s.turn))].reverse();
  const selectedTurn =
    route.view.kind === "turn" ? route.view.turn : turn || turns[0];
  const view =
    route.view.kind === "turn" && selectedTurn
      ? { kind: "turn" as const, turn: selectedTurn }
      : route.view;
  const viewKey = JSON.stringify(view);
  const [summary, setSummary] = useState<{
    key: string;
    changes: FileChange[];
  }>();
  const onSummary = useCallback(
    (changes: FileChange[]) => setSummary({ key: viewKey, changes }),
    [viewKey],
  );
  const shown =
    view.kind === "conversation"
      ? data.changes
      : summary?.key === viewKey
        ? summary.changes
        : [];
  function resize(value: number) {
    const next = clamp(value);
    setWidth(next);
    try {
      localStorage.setItem("alex.files.width", String(next));
    } catch {
      /* Session-only sizing. */
    }
  }
  function tab(value: string) {
    navigate(filesPath(id) + (value === "all" ? "?tab=all" : viewQuery(view)));
  }
  const total = shown.reduce(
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
            if (route.path)
              navigate(
                filesPath(id) +
                  (route.tab === "all" ? "?tab=all" : viewQuery(view)),
              );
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
          <Tabs value={route.tab} onValueChange={(v) => tab(String(v))}>
            <TabsList className="min-h-11">
              <TabsTrigger value="changes">Changes</TabsTrigger>
              <TabsTrigger value="all">All files</TabsTrigger>
            </TabsList>
          </Tabs>
        )}
        {route.path && (
          <Button
            variant="ghost"
            className="ms-auto min-h-11 min-w-11"
            aria-label="Close files"
            onClick={() => navigate(`/c/${id}`)}
          >
            <X />
          </Button>
        )}
      </div>
      {!route.path && route.tab === "changes" && (
        <div className="flex shrink-0 flex-col gap-2 border-b px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <ToggleGroup
              value={[view.kind === "turn" ? "turn" : "conversation"]}
              onValueChange={(v) => {
                if (v[0] === "turn" && selectedTurn)
                  navigate(
                    filesPath(id) +
                      viewQuery({ kind: "turn", turn: selectedTurn }),
                  );
                else if (v[0] === "conversation") navigate(filesPath(id));
              }}
            >
              <ToggleGroupItem className="min-h-11" value="conversation">
                Conversation
              </ToggleGroupItem>
              <ToggleGroupItem
                className="min-h-11"
                value="turn"
                disabled={!turns.length}
              >
                Turn
              </ToggleGroupItem>
            </ToggleGroup>
            <span className="text-xs text-muted-foreground">
              {shown.length} files +{total.additions} −{total.deletions}
            </span>
          </div>
          {view.kind === "turn" && (
            <label className="flex min-h-11 items-center gap-2 text-sm">
              Turn
              <select
                aria-label="Turn"
                className="min-h-11 min-w-0 flex-1 rounded-md border bg-background px-2 text-base"
                value={selectedTurn}
                onChange={(e) => {
                  setTurn(e.target.value);
                  navigate(
                    filesPath(id) +
                      viewQuery({ kind: "turn", turn: e.target.value }),
                  );
                }}
              >
                {turns.map((t, i) => (
                  <option key={t} value={t}>
                    Turn {turns.length - i}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      )}
      <div className="hidden shrink-0 justify-end border-b px-3 lg:flex">
        <ToggleGroup
          aria-label="Diff layout"
          value={[split ? "split" : "unified"]}
          onValueChange={(v) => setSplit(v[0] === "split")}
        >
          <ToggleGroupItem className="min-h-11" value="unified">
            Unified
          </ToggleGroupItem>
          <ToggleGroupItem className="min-h-11" value="split">
            Split
          </ToggleGroupItem>
        </ToggleGroup>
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
              key={route.path + JSON.stringify(view)}
              path={route.path}
              data={data}
              view={view}
              {...(route.line ? { line: route.line } : {})}
              split={split && wide}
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
            <ChangeDiffs
              key={JSON.stringify(view)}
              onSummary={onSummary}
              data={data}
              id={id}
              view={view}
              split={split && wide}
            />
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
