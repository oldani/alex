import { useCallback, useMemo } from "react";
import { FileDiff } from "@pierre/diffs/react";
import { parseDiffFromFile } from "@pierre/diffs";
import type { ConversationFilesState } from "./use-conversation-files";
import { PierreProvider, useDiffOptions } from "./pierre";
import { Failed, LoadingFiles, Note } from "./changes";
import { sideNote } from "./sides";
import { useLoad } from "./use-load";
/** One file's diff: uncommitted (HEAD against disk) or in `commit`. */
export default function DiffView({
  data,
  path,
  commit,
}: {
  data: ConversationFilesState;
  path: string;
  commit?: string;
}) {
  const { diff, revision } = data;
  // Uncommitted diffs follow the disk; a commit's never changes.
  const refresh = commit ? 0 : revision;
  const { value, error, retry } = useLoad(
    useCallback(() => {
      void refresh;
      return diff(path, commit);
    }, [diff, path, commit, refresh]),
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
    const same = old?.contents === next?.contents;
    return same || (!old && !next) ? null : parseDiffFromFile(old, next);
  }, [value, path]);
  if (error) return <Failed error={error} retry={retry} />;
  if (!value || value.path !== path) return <LoadingFiles />;
  const note = sideNote(value.old) || sideNote(value.new);
  return (
    <PierreProvider>
      <div className="h-full min-h-0 overflow-auto overscroll-contain">
        {note ? (
          <Note>{note}</Note>
        ) : fileDiff ? (
          <FileDiff fileDiff={fileDiff} options={options} />
        ) : (
          <Note>No changes.</Note>
        )}
      </div>
    </PierreProvider>
  );
}
