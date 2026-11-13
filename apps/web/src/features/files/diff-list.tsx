import { useMemo, useRef } from "react";
import { Link } from "wouter";
import { CodeView } from "@pierre/diffs/react";
import { parseDiffFromFile, type CodeViewItem } from "@pierre/diffs";
import type {
  FileDiff,
  FileChange,
  Side,
  ChangesView,
} from "@plugins/files/contract";
import { Button } from "@/components/ui/button";
import { PierreProvider, useDiffOptions } from "./pierre";
import { useReviewSurface, type ReviewMark } from "./review-surface";
import { filePath, viewQuery } from "./routes";
export function sideNote(side: Side): string {
  switch (side.kind) {
    case "text":
    case "missing":
      return "";
    case "binary":
      return `Binary file, ${(side.size / 1024).toFixed(1)} KB`;
    case "tooLarge":
      return `Too large to show (${(side.size / 1024 / 1024).toFixed(1)} MB)`;
    case "unavailable":
      return "No longer available";
  }
}
export default function DiffList({
  files,
  changes,
  id,
  view,
  split = false,
  more = [],
  load,
}: {
  files: FileDiff[];
  changes: FileChange[];
  id: string;
  view: ChangesView;
  split?: boolean;
  more?: string[];
  load?: (path: string) => void;
}) {
  const options = useDiffOptions(split);
  const { annotations, renderAnnotation, select, bar, enabled } =
    useReviewSurface();
  const versions = useRef(new Map<string, number>());
  const items = useMemo(
    () =>
      files.map((file): CodeViewItem<ReviewMark> => {
        const version = (versions.current.get(file.path) ?? 0) + 1;
        versions.current.set(file.path, version);
        const note = sideNote(file.old) || sideNote(file.new);
        if (note)
          return {
            id: file.path,
            type: "file",
            file: { name: file.path, contents: note },
            version,
          };
        return {
          id: file.path,
          type: "diff",
          annotations: annotations(
            file.path,
            "diff",
            file.old.kind === "text" ? file.old.text : undefined,
            file.new.kind === "text" ? file.new.text : undefined,
          ),
          fileDiff: parseDiffFromFile(
            file.old.kind === "text"
              ? { name: file.path, contents: file.old.text }
              : null,
            file.new.kind === "text"
              ? { name: file.path, contents: file.new.text }
              : null,
          ),
          version,
        };
      }),
    [files, annotations],
  );
  return (
    <PierreProvider>
      <div className="flex h-full min-h-0 flex-col">
        <CodeView<ReviewMark>
          items={items}
          className="min-h-0 flex-1 overflow-auto overscroll-contain"
          renderAnnotation={(...args) => renderAnnotation(args[0])}
          options={{
            ...options,
            stickyHeaders: true,
            enableLineSelection: enabled,
            onLineSelectionEnd: (range, context) => {
              const file = files.find((f) => f.path === context.item.id);
              if (file)
                select(
                  file.path,
                  "diff",
                  range,
                  file.old.kind === "text" ? file.old.text : undefined,
                  file.new.kind === "text" ? file.new.text : undefined,
                );
            },
          }}
          renderCustomHeader={(item) => {
            const change = changes.find((c) => c.path === item.id),
              segments = item.id.split("/");
            return (
              <Link
                className="flex min-h-14 items-center justify-between gap-3 border-b bg-background px-3 py-2"
                href={filePath(id, item.id) + viewQuery(view)}
                title={item.id}
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-medium underline">
                    {segments.at(-1)}
                  </span>
                  {segments.length > 1 && (
                    <span
                      className="block truncate text-xs text-muted-foreground"
                      dir="rtl"
                    >
                      {segments.slice(0, -1).join("/")}
                    </span>
                  )}
                </span>
                {change && (
                  <span className="shrink-0 font-mono text-xs">
                    +{change.additions} −{change.deletions}
                  </span>
                )}
              </Link>
            );
          }}
          renderCodeViewFooter={() =>
            more.map((path) => (
              <div
                key={path}
                className="flex min-h-11 items-center justify-between gap-2 border-t px-3"
              >
                <span className="truncate" title={path}>
                  {path}
                </span>
                <Button variant="outline" onClick={() => load?.(path)}>
                  Load
                </Button>
              </div>
            ))
          }
        />
        {bar}
      </div>
    </PierreProvider>
  );
}
