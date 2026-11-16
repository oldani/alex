import { useConversationFiles, useQuery } from "./use-conversation-files";
import { ChangeTree, Failed, LoadingFiles, Note } from "./changes";
/** One commit's message and the files it changed in this folder. */
export default function CommitView({ hash }: { hash: string }) {
  const data = useConversationFiles();
  const { value, error, retry } = useQuery(data.queries.commit(hash));
  if (error) return <Failed error={error} retry={retry} />;
  if (!value) return <LoadingFiles />;
  const [subject, ...body] = value.message.split("\n");
  const details = body.join("\n").trim();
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
      </div>
      {value.files.length ? (
        <div className="pt-1">
          <ChangeTree
            changes={value.files}
            commit={hash}
            memory={`${data.id}:commit:${hash}`}
          />
        </div>
      ) : (
        <Note>No file changes in this folder.</Note>
      )}
      {value.truncated && <Note>Showing the first 1,000 files.</Note>}
    </div>
  );
}
