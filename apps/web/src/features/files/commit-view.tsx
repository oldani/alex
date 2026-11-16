import { useCallback } from "react";
import type { ConversationFilesState } from "./use-conversation-files";
import { commitPath } from "./routes";
import { useLoad } from "./use-load";
import { ChangeRow, Failed, LoadingFiles, Note } from "./changes";
/** One commit's message and the files it changed in this folder. Commits never change, so it loads once. */
export default function CommitView({
  data,
  id,
  hash,
}: {
  data: ConversationFilesState;
  id: string;
  hash: string;
}) {
  const { commit } = data;
  const { value, error, retry } = useLoad(
    useCallback(() => commit(hash), [commit, hash]),
  );
  if (error) return <Failed error={error} retry={retry} />;
  if (!value?.hash.startsWith(hash)) return <LoadingFiles />;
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
        <ul className="pt-1">
          {value.files.map((change) => (
            <li key={change.path}>
              <ChangeRow
                change={change}
                href={commitPath(id, hash, change.path)}
              />
            </li>
          ))}
        </ul>
      ) : (
        <Note>No file changes in this folder.</Note>
      )}
      {value.truncated && <Note>Showing the first 1,000 files.</Note>}
    </div>
  );
}
