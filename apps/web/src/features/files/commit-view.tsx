import { useFolderFiles, useQuery } from "./use-folder-files";
import { openReview } from "@/features/reviews/review-store";
import {
  ChangeTree,
  Failed,
  LoadingFiles,
  Note,
  ReviewButton,
} from "./changes";
/** One commit's message and the files it changed in this folder. */
export default function CommitView({ hash }: { hash: string }) {
  const data = useFolderFiles();
  const { value, error, retry } = useQuery(data.queries.commit(hash));
  if (!value)
    return error ? <Failed error={error} retry={retry} /> : <LoadingFiles />;
  const [subject, ...body] = value.message.split("\n");
  const details = body.join("\n").trim();
  const parent = data.conversation;
  return (
    <div className="h-full overflow-y-auto overscroll-contain pb-4">
      <div className="flex flex-col gap-1 border-b px-4 py-3">
        <h3 className="text-sm font-medium break-words">{subject}</h3>
        <p className="text-xs text-muted-foreground">
          {value.author} · {new Date(value.time).toLocaleString()}
        </p>
        {details && (
          <pre className="mt-1 font-sans text-xs whitespace-pre-wrap text-muted-foreground">
            {details}
          </pre>
        )}
        {parent && (
          <div className="mt-2 flex flex-wrap gap-2">
            <ReviewButton
              label="Review this commit"
              onClick={() =>
                openReview({
                  parent,
                  target: { kind: "commit", ref: hash },
                })
              }
            >
              Review commit
            </ReviewButton>
            <ReviewButton
              label="Review from this commit to the latest"
              onClick={() =>
                openReview({
                  parent,
                  target: { kind: "range", from: hash },
                })
              }
            >
              Review from here
            </ReviewButton>
          </div>
        )}
      </div>
      {value.files.length ? (
        <div className="pt-1">
          <ChangeTree
            changes={value.files}
            commit={hash}
            memory={`${data.key}:commit:${hash}`}
          />
        </div>
      ) : (
        <Note>No file changes in this folder.</Note>
      )}
      {value.truncated && <Note>Showing the first 1,000 files.</Note>}
    </div>
  );
}
