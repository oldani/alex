import { lazy, Suspense, useEffect, useState } from "react";
import { Link } from "wouter";
import { filePath, viewQuery } from "./routes";
import type {
  ChangesView,
  DiffBatch,
  FileChange,
  Step,
} from "@plugins/files/contract";
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleTrigger,
  TraceCollapsibleContent,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/api";
import type { ConversationFilesState } from "./use-conversation-files";
const DiffList = lazy(() => import("./diff-list"));
export function LoadingFiles() {
  return (
    <div
      role="status"
      aria-label="Loading files"
      className="flex flex-col gap-3 p-4"
    >
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-11 w-full" />
      <Skeleton className="h-11 w-3/4" />
    </div>
  );
}
export function ChangeDiffs({
  data,
  id,
  view,
  split = false,
  onSummary,
}: {
  data: ConversationFilesState;
  id: string;
  view: ChangesView;
  split?: boolean;
  onSummary?: (changes: FileChange[]) => void;
}) {
  const [result, setResult] = useState<DiffBatch>();
  useEffect(() => {
    if (result) onSummary?.(result.changes);
  }, [onSummary, result]);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const key = JSON.stringify({
    view,
    revision: data.revision,
    changes: data.changes,
    steps: data.steps,
    retry,
  });
  useEffect(() => {
    let current = true;
    setError("");
    void data.diffs(JSON.parse(key).view).then(
      (value) => {
        if (current) setResult(value);
      },
      (e) => {
        if (current) setError(errorMessage(e));
      },
    );
    return () => {
      current = false;
    };
  }, [data.diffs, key]);
  if (error)
    return (
      <div role="alert" className="flex flex-col gap-3 p-4">
        <p>{error}</p>
        <Button variant="outline" onClick={() => setRetry((n) => n + 1)}>
          Try again
        </Button>
      </div>
    );
  if (!result) return <LoadingFiles />;
  const untracked =
    view.kind === "turn" &&
    data.steps.some((s) => s.turn === view.turn && s.untracked);
  if (!result.files.length && !result.more.length)
    return (
      <p className="p-4 text-sm text-muted-foreground">
        {untracked
          ? "Some changes in this turn weren’t tracked."
          : "No changes yet."}
      </p>
    );
  return (
    <div className="flex h-full min-h-0 flex-col">
      {untracked && (
        <p className="shrink-0 p-3 text-sm">
          Some changes in this turn weren’t tracked.
        </p>
      )}
      <div className="min-h-0 flex-1">
        <Suspense fallback={<LoadingFiles />}>
          <DiffList
            files={result.files}
            changes={result.changes}
            more={result.more}
            id={id}
            view={view}
            split={split}
            load={(path) => {
              void data.diff(path, view).then(
                (file) =>
                  setResult(
                    (r) =>
                      r && {
                        changes: r.changes,
                        files: [...r.files, file],
                        more: r.more.filter((p) => p !== path),
                      },
                  ),
                (e) => setError(errorMessage(e)),
              );
            }}
          />
        </Suspense>
      </div>
    </div>
  );
}
export function StepChanges({
  step,
  data,
  id,
}: {
  step: Step;
  data: ConversationFilesState;
  id: string;
}) {
  const [open, setOpen] = useState(false);
  const additions = step.files.reduce((n, f) => n + f.additions, 0),
    deletions = step.files.reduce((n, f) => n + f.deletions, 0);
  return (
    <Trace>
      <TraceCollapsible open={open} onOpenChange={setOpen}>
        <TraceCollapsibleTrigger>
          <TraceLine>
            <TraceTitle>
              {step.untracked
                ? "Changes not tracked"
                : `Changed ${step.files.length + step.more} files +${additions} −${deletions}`}
            </TraceTitle>
          </TraceLine>
        </TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          {open && (
            <div className="h-[60vh]">
              <ChangeDiffs
                data={data}
                id={id}
                view={{ kind: "step", entry: step.entry }}
              />
            </div>
          )}
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  );
}
export function TurnChanges({
  turn,
  data,
  id,
}: {
  turn: string;
  data: ConversationFilesState;
  id: string;
}) {
  const steps = data.steps.filter((s) => s.turn === turn);
  // A summary links to the exact turn view; contents/counts are fetched from its immutable snapshot pair.
  const [result, setResult] = useState<DiffBatch>({
    files: [],
    more: [],
    changes: [],
  });
  useEffect(() => {
    let current = true;
    void data.diffs({ kind: "turn", turn }).then(
      (r) => {
        if (current) setResult(r);
      },
      () => {},
    );
    return () => {
      current = false;
    };
  }, [data.diffs, turn]);
  return (
    <section
      aria-label="Turn changes"
      className="flex flex-col gap-1 py-3 text-sm"
    >
      {steps.some((s) => s.untracked) && (
        <p>Some changes in this turn weren't tracked.</p>
      )}
      {result.changes.map((file) => (
        <Link
          key={file.path}
          className="flex min-h-11 items-center justify-between gap-3"
          href={filePath(id, file.path) + viewQuery({ kind: "turn", turn })}
        >
          <span className="truncate underline" title={file.path}>
            {file.path}
          </span>
          <span className="shrink-0 font-mono text-xs">
            +{file.additions} −{file.deletions}
          </span>
        </Link>
      ))}
    </section>
  );
}
