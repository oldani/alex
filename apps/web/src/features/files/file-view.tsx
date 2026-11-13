import { useEffect, useMemo, useRef, useState } from "react";
import type { SelectedLineRange } from "@pierre/diffs";
import { useReviewSurface, type ReviewMark } from "./review-surface";
import { File, MultiFileDiff } from "@pierre/diffs/react";
import type { ChangesView, FileDiff, Side } from "@plugins/files/contract";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/api";
import type { ConversationFilesState } from "./use-conversation-files";
import { PierreProvider, useDiffOptions } from "./pierre";
import { LoadingFiles } from "./changes";
import { sideNote } from "./diff-list";
export default function FileView({
  path,
  data,
  view,
  line,
  split = false,
}: {
  path: string;
  data: ConversationFilesState;
  view: ChangesView;
  line?: number;
  split?: boolean;
}) {
  const surface = useReviewSurface();
  const [selectedLines, setSelectedLines] = useState<SelectedLineRange | null>(
    line ? { start: line, end: line, side: "additions" } : null,
  );
  const [loaded, setLoaded] = useState<{
    diff: FileDiff | undefined;
    side: Side;
  }>();
  const [mode, setMode] = useState("diff"),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  const key = JSON.stringify({ path, view, revision: data.revision, retry });
  useEffect(() => {
    let current = true;
    setLoaded(undefined);
    setError("");
    const request: { path: string; view: ChangesView } = JSON.parse(key);
    void Promise.allSettled([
      data.diff(request.path, request.view),
      data.read(request.path),
    ]).then(([diff, read]) => {
      if (!current) return;
      if (diff.status === "rejected" && read.status === "rejected") {
        setError(errorMessage(read.reason));
        return;
      }
      setLoaded({
        diff: diff.status === "fulfilled" ? diff.value : undefined,
        side:
          read.status === "fulfilled"
            ? read.value
            : diff.status === "fulfilled"
              ? diff.value.new
              : { kind: "missing" },
      });
    });
    return () => {
      current = false;
    };
  }, [data.diff, data.read, key]);
  const options = useDiffOptions(split);
  const scrolled = useRef("");
  const fileOptions = {
    ...options,
    enableLineSelection: surface.enabled,
    onLineSelectionChange: setSelectedLines,
    onLineSelectionEnd: (range: SelectedLineRange | null) => {
      setSelectedLines(range);
      const diff = mode === "diff" && loaded?.diff;
      surface.select(
        path,
        diff ? "diff" : "file",
        range,
        diff && diff.old.kind === "text" ? diff.old.text : undefined,
        diff
          ? diff.new.kind === "text"
            ? diff.new.text
            : undefined
          : loaded?.side.kind === "text"
            ? loaded.side.text
            : undefined,
      );
    },
    onPostRender: (node: HTMLElement) => {
      const targetKey = `${path}:${line}`;
      if (line && scrolled.current !== targetKey) {
        const element = (node.shadowRoot ?? node).querySelector(
          `[data-line="${line}"]`,
        );
        if (element) {
          element.scrollIntoView({ block: "center" });
          scrolled.current = targetKey;
        }
      }
    },
  };
  const oldFile = useMemo(
    () =>
      loaded?.diff?.old.kind === "text"
        ? { name: path, contents: loaded.diff.old.text }
        : null,
    [loaded, path],
  );
  const newFile = useMemo(
    () =>
      loaded?.diff?.new.kind === "text"
        ? { name: path, contents: loaded.diff.new.text }
        : null,
    [loaded, path],
  );
  const file = useMemo(
    () => ({
      name: path,
      contents: loaded?.side.kind === "text" ? loaded.side.text : "",
    }),
    [loaded, path],
  );
  if (error)
    return (
      <div role="alert" className="p-4">
        <p>{error}</p>
        <Button variant="outline" onClick={() => setRetry((n) => n + 1)}>
          Try again
        </Button>
      </div>
    );
  if (!loaded) return <LoadingFiles />;
  const diff = mode === "diff" && loaded.diff;
  const note = diff
    ? sideNote(diff.old) || sideNote(diff.new)
    : sideNote(loaded.side) ||
      (loaded.side.kind === "missing" ? "File no longer exists." : "");
  return (
    <PierreProvider>
      <div className="flex h-full min-h-0 flex-col">
        {loaded.diff && (
          <ToggleGroup
            className="m-3"
            value={[mode]}
            onValueChange={(v) => {
              if (v[0]) setMode(v[0]);
            }}
          >
            <ToggleGroupItem className="min-h-11" value="diff">
              Diff
            </ToggleGroupItem>
            <ToggleGroupItem className="min-h-11" value="file">
              File
            </ToggleGroupItem>
          </ToggleGroup>
        )}
        <div className="min-h-0 flex-1 overflow-auto overscroll-contain">
          {note ? (
            <p className="p-4 text-sm text-muted-foreground">{note}</p>
          ) : diff ? (
            <MultiFileDiff<ReviewMark>
              lineAnnotations={surface.annotations(
                path,
                "diff",
                oldFile?.contents,
                newFile?.contents,
              )}
              renderAnnotation={surface.renderAnnotation}
              {...(oldFile
                ? { oldFile, newFile }
                : {
                    oldFile: null,
                    newFile: newFile ?? { name: path, contents: "" },
                  })}
              options={fileOptions}
              selectedLines={selectedLines}
            />
          ) : (
            <File<ReviewMark>
              lineAnnotations={surface.annotations(
                path,
                "file",
                undefined,
                file.contents,
              )}
              renderAnnotation={surface.renderAnnotation}
              file={file}
              options={fileOptions}
              selectedLines={selectedLines}
            />
          )}
        </div>
        {surface.bar}
      </div>
    </PierreProvider>
  );
}
