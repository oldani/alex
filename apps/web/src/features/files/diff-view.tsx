import { useCallback, useMemo, useState } from "react";
import { File, FileDiff } from "@pierre/diffs/react";
import { parseDiffFromFile } from "@pierre/diffs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { ConversationFilesState } from "./use-conversation-files";
import { PierreProvider, useDiffOptions } from "./pierre";
import { Failed, LoadingFiles, Note } from "./changes";
import { sideNote } from "./sides";
import { useLoad } from "./use-load";
/** One file's diff: uncommitted (HEAD against disk) or in `commit`, with the new side as a whole file. */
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
  const [mode, setMode] = useState("diff");
  const options = useDiffOptions();
  const files = useMemo(() => {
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
    return {
      new: next,
      diff: same || (!old && !next) ? null : parseDiffFromFile(old, next),
    };
  }, [value, path]);
  if (error) return <Failed error={error} retry={retry} />;
  if (!value || !files || value.path !== path) return <LoadingFiles />;
  const note = sideNote(value.old) || sideNote(value.new);
  return (
    <PierreProvider>
      <div className="flex h-full min-h-0 flex-col">
        <ToggleGroup
          className="m-3"
          value={[mode]}
          onValueChange={(v) => {
            if (v[0]) setMode(v[0]);
          }}
        >
          <ToggleGroupItem className="min-h-11" value="diff">
            Diff
          </ToggleGroupItem>
          <ToggleGroupItem className="min-h-11" value="file">
            File
          </ToggleGroupItem>
        </ToggleGroup>
        <div className="min-h-0 flex-1 overflow-auto overscroll-contain">
          {mode === "file" ? (
            files.new ? (
              <File file={files.new} options={options} />
            ) : (
              <Note>{sideNote(value.new) || "File deleted."}</Note>
            )
          ) : note ? (
            <Note>{note}</Note>
          ) : files.diff ? (
            <FileDiff fileDiff={files.diff} options={options} />
          ) : (
            <Note>No changes.</Note>
          )}
        </div>
      </div>
    </PierreProvider>
  );
}
