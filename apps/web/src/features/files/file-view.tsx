import { useCallback, useMemo } from "react";
import { File } from "@pierre/diffs/react";
import type { ConversationFilesState } from "./use-conversation-files";
import { PierreProvider, useDiffOptions } from "./pierre";
import { Failed, LoadingFiles, Note } from "./changes";
import { sideNote } from "./sides";
import { useLoad } from "./use-load";
/** A file in the folder, as it is on disk now. */
export default function FileView({
  data,
  path,
}: {
  data: ConversationFilesState;
  path: string;
}) {
  const { read, revision } = data;
  const { value, error, retry } = useLoad(
    useCallback(() => {
      void revision;
      return read(path).then((side) => ({ path, side }));
    }, [read, path, revision]),
  );
  const options = useDiffOptions();
  const text = value?.side.kind === "text" ? value.side.text : undefined;
  const file = useMemo(
    () => ({ name: path, contents: text ?? "" }),
    [path, text],
  );
  if (error) return <Failed error={error} retry={retry} />;
  if (!value || value.path !== path) return <LoadingFiles />;
  const note = sideNote(value.side);
  return (
    <PierreProvider>
      <div className="h-full min-h-0 overflow-auto overscroll-contain">
        {note ? <Note>{note}</Note> : <File file={file} options={options} />}
      </div>
    </PierreProvider>
  );
}
