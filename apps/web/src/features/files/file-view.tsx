import { useMemo } from "react";
import { File } from "@pierre/diffs/react";
import type { LineAnnotation } from "@pierre/diffs";
import { useFolderFiles, useQuery } from "./use-folder-files";
import { useDiffOptions } from "./pierre";
import { Failed, LoadingFiles, Note, Stale } from "./changes";
import { sideNote } from "./sides";
import { type CommentMark, useCommentSurface } from "./comment-surface";
/** A file in the folder, as it is on disk now. */
export default function FileView({ path }: { path: string }) {
  const data = useFolderFiles();
  const { value, error, retry } = useQuery(data.queries.read(path));
  const base = useDiffOptions();
  const text = value?.kind === "text" ? value.text : "";
  const file = useMemo(() => ({ name: path, contents: text }), [path, text]);
  const place = useMemo(
    () => ({ path, view: "file" as const, stage: null, commit: null }),
    [path],
  );
  const surface = useCommentSurface(
    place,
    undefined,
    value?.kind === "text" ? value.text : undefined,
  );
  const options = useMemo(
    () => ({ ...base, ...surface.options }),
    [base, surface.options],
  );
  const lineAnnotations = useMemo(
    () =>
      surface.lineAnnotations.map(
        ({ lineNumber, metadata }) =>
          ({ lineNumber, metadata }) as LineAnnotation<CommentMark>,
      ),
    [surface.lineAnnotations],
  );
  if (!value)
    return error ? <Failed error={error} retry={retry} /> : <LoadingFiles />;
  const note =
    value.kind === "missing" ? "This file no longer exists." : sideNote(value);
  return (
    <div className="h-full min-h-0 overflow-auto overscroll-contain">
      {error && <Stale error={error} retry={retry} />}
      {surface.above}
      {note ? (
        <Note>{note}</Note>
      ) : (
        <File<CommentMark>
          file={file}
          options={options}
          lineAnnotations={lineAnnotations}
          renderAnnotation={surface.renderAnnotation}
          selectedLines={surface.selectedLines}
        />
      )}
    </div>
  );
}
