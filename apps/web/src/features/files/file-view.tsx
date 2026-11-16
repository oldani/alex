import { useMemo } from "react";
import { File } from "@pierre/diffs/react";
import { useConversationFiles, useQuery } from "./use-conversation-files";
import { useDiffOptions } from "./pierre";
import { Failed, LoadingFiles, Note, Stale } from "./changes";
import { sideNote } from "./sides";
/** A file in the folder, as it is on disk now. */
export default function FileView({ path }: { path: string }) {
  const data = useConversationFiles();
  const { value, error, retry } = useQuery(data.queries.read(path));
  const options = useDiffOptions();
  const text = value?.kind === "text" ? value.text : "";
  const file = useMemo(() => ({ name: path, contents: text }), [path, text]);
  if (!value)
    return error ? <Failed error={error} retry={retry} /> : <LoadingFiles />;
  const note =
    value.kind === "missing" ? "This file no longer exists." : sideNote(value);
  return (
    <div className="h-full min-h-0 overflow-auto overscroll-contain">
      {error && <Stale error={error} retry={retry} />}
      {note ? <Note>{note}</Note> : <File file={file} options={options} />}
    </div>
  );
}
