import { useMemo } from "react";
import type { Stage } from "@plugins/files/contract";
import { FileDiff } from "@pierre/diffs/react";
import { parseDiffFromFile } from "@pierre/diffs";
import { useFolderFiles, useQuery } from "./use-folder-files";
import { useDiffOptions } from "./pierre";
import { Failed, LoadingFiles, Note, Stale } from "./changes";
import { sideNote } from "./sides";
/** One file's diff: uncommitted (HEAD against disk, or one `stage` of it) or in `commit`. */
export default function DiffView({
  path,
  commit,
  stage,
}: {
  path: string;
  commit?: string;
  stage?: Stage;
}) {
  const data = useFolderFiles();
  const { value, error, retry } = useQuery(
    data.queries.diff(path, commit, stage),
  );
  const options = useDiffOptions();
  const fileDiff = useMemo(() => {
    if (!value) return undefined;
    const old =
      value.old.kind === "text"
        ? { name: path, contents: value.old.text }
        : null;
    const next =
      value.new.kind === "text"
        ? { name: path, contents: value.new.text }
        : null;
    if (old?.contents === next?.contents || (!old && !next)) return null;
    return parseDiffFromFile(old, next);
  }, [value, path]);
  if (!value)
    return error ? <Failed error={error} retry={retry} /> : <LoadingFiles />;
  const note = sideNote(value.old) || sideNote(value.new);
  return (
    <div className="h-full min-h-0 overflow-auto overscroll-contain">
      {error && <Stale error={error} retry={retry} />}
      {note ? (
        <Note>{note}</Note>
      ) : fileDiff ? (
        <FileDiff fileDiff={fileDiff} options={options} />
      ) : (
        <Note>No changes.</Note>
      )}
    </div>
  );
}
