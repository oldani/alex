import { useMemo } from "react";
import { File } from "@pierre/diffs/react";
import { useConversationFiles, useQuery } from "./use-conversation-files";
import { useDiffOptions } from "./pierre";
import { Failed, LoadingFiles, Note } from "./changes";
import { sideNote } from "./sides";
/** A file in the folder, as it is on disk now. */
export default function FileView({ path }: { path: string }) {
  const data = useConversationFiles();
  const { value, error, retry } = useQuery(data.queries.read(path));
  const options = useDiffOptions();
  const text = value?.kind === "text" ? value.text : "";
  const file = useMemo(() => ({ name: path, contents: text }), [path, text]);
  if (error) return <Failed error={error} retry={retry} />;
  if (!value) return <LoadingFiles />;
  const note = sideNote(value);
  return (
    <div className="h-full min-h-0 overflow-auto overscroll-contain">
      {note ? <Note>{note}</Note> : <File file={file} options={options} />}
    </div>
  );
}
