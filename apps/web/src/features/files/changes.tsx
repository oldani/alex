import { lazy, Suspense, useEffect, useState } from "react";
import type { DiffBatch } from "@plugins/files/contract";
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
/** The conversation's diffs, loaded again whenever its snapshot revision changes. */
export function ChangeDiffs({
  data,
  id,
}: {
  data: ConversationFilesState;
  id: string;
}) {
  const [result, setResult] = useState<DiffBatch>();
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const { diffs, revision } = data;
  useEffect(() => {
    let current = true;
    void retry;
    void revision;
    setError("");
    diffs().then(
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
  }, [diffs, revision, retry]);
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
  if (!result.files.length && !result.more.length)
    return <p className="p-4 text-sm text-muted-foreground">No changes yet.</p>;
  return (
    <Suspense fallback={<LoadingFiles />}>
      <DiffList
        files={result.files}
        changes={data.changes}
        more={result.more}
        id={id}
        load={(path) => {
          data.diff(path).then(
            (file) =>
              setResult(
                (r) =>
                  r && {
                    files: [...r.files, file],
                    more: r.more.filter((p) => p !== path),
                  },
              ),
            (e) => setError(errorMessage(e)),
          );
        }}
      />
    </Suspense>
  );
}
