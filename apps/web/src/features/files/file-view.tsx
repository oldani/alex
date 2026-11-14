import { useEffect, useMemo, useState } from "react";
import { File, MultiFileDiff } from "@pierre/diffs/react";
import type { FileDiff, Side } from "@plugins/files/contract";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/api";
import type { ConversationFilesState } from "./use-conversation-files";
import { PierreProvider, useDiffOptions } from "./pierre";
import { LoadingFiles } from "./changes";
import { sideNote } from "./diff-list";
type Loaded = { diff: FileDiff | undefined; side: Side };
/** A changed file, as its diff or as the file itself; any other file as itself. */
export default function FileView({
  path,
  data,
}: {
  path: string;
  data: ConversationFilesState;
}) {
  const [loaded, setLoaded] = useState<Loaded>();
  const [mode, setMode] = useState("diff"),
    [error, setError] = useState(""),
    [retry, setRetry] = useState(0);
  const { diff: loadDiff, read: loadRead, revision } = data;
  useEffect(() => {
    let current = true;
    void retry;
    void revision;
    setError("");
    // A changed file's diff carries its disk contents; anything else is read as a plain file.
    loadDiff(path)
      .then(
        (diff): Promise<Loaded> | Loaded => ({ diff, side: diff.new }),
        () => loadRead(path).then((side) => ({ diff: undefined, side })),
      )
      .then(
        (value) => {
          if (current) setLoaded(value);
        },
        (e) => {
          if (current) setError(errorMessage(e));
        },
      );
    return () => {
      current = false;
    };
  }, [loadDiff, loadRead, path, revision, retry]);
  const text = loaded?.side.kind === "text" ? loaded.side.text : undefined;
  const options = useDiffOptions();
  const oldFile = useMemo(
    () =>
      loaded?.diff?.old.kind === "text"
        ? { name: path, contents: loaded.diff.old.text }
        : null,
    [loaded, path],
  );
  const file = useMemo(
    () => ({ name: path, contents: text ?? "" }),
    [path, text],
  );
  if (error)
    return (
      <div role="alert" className="p-4">
        <p>{error}</p>
        <Button variant="outline" onClick={() => setRetry((n) => n + 1)}>
          Try again
        </Button>
      </div>
    );
  if (!loaded) return <LoadingFiles />;
  const diff = mode === "diff" ? loaded.diff : undefined;
  const note = diff
    ? sideNote(diff.old) || sideNote(diff.new)
    : sideNote(loaded.side) ||
      (loaded.side.kind === "missing" ? "File no longer exists." : "");
  return (
    <PierreProvider>
      <div className="flex h-full min-h-0 flex-col">
        {loaded.diff && (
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
        )}
        <div className="min-h-0 flex-1 overflow-auto overscroll-contain">
          {note ? (
            <p className="p-4 text-sm text-muted-foreground">{note}</p>
          ) : diff ? (
            <MultiFileDiff oldFile={oldFile} newFile={file} options={options} />
          ) : (
            <File file={file} options={options} />
          )}
        </div>
      </div>
    </PierreProvider>
  );
}
