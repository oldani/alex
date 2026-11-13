import { useCallback, useState, useId } from "react";
import type { DiffLineAnnotation, SelectedLineRange } from "@pierre/diffs";
import {
  MAX_COMMENT_LINES,
  MAX_QUOTE_CHARS,
  type ReviewComment,
} from "@plugins/chat/contract";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { uuidv7 } from "@/lib/ids";
import { useReview } from "./review-context";
import { commentLocation, outdated, quoteLines } from "./review";
export type ReviewMark =
  | { kind: "comment"; comment: ReviewComment; outdated: boolean }
  | { kind: "editor" };
type Target = {
  path: string;
  view: ReviewComment["view"];
  side: ReviewComment["side"];
  start: number;
  end: number;
  quote: string;
};
type Editor = Target & { id?: string; text: string };
function CommentEditor({
  editor,
  save,
  cancel,
}: {
  editor: Editor;
  save: (text: string) => void;
  cancel: () => void;
}) {
  const [text, setText] = useState(editor.text);
  const id = useId();
  return (
    <form
      className="flex flex-col gap-2 p-3 font-sans"
      onSubmit={(e) => {
        e.preventDefault();
        if (text.trim()) save(text);
      }}
    >
      <Field>
        <FieldLabel htmlFor={id}>
          Comment on {commentLocation(editor)}
        </FieldLabel>
        <Textarea
          id={id}
          aria-label="Review comment"
          className="min-h-24 text-base"
          maxLength={4000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          autoFocus
        />
      </Field>
      <div className="flex gap-2">
        <Button type="submit" className="min-h-11" disabled={!text.trim()}>
          Save
        </Button>
        <Button
          type="button"
          className="min-h-11"
          variant="outline"
          onClick={cancel}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
/** Shared annotation and selection behavior for single files, diffs, and virtualized multi-file lists. */
export function useReviewSurface() {
  const review = useReview();
  const [selection, setSelection] = useState<Target | null>(null),
    [editor, setEditor] = useState<Editor | null>(null);
  const select = useCallback(
    (
      path: string,
      view: Target["view"],
      range: SelectedLineRange | null,
      oldText: string | undefined,
      newText: string | undefined,
    ) => {
      if (
        !review ||
        !range ||
        (range.endSide && range.side && range.endSide !== range.side)
      ) {
        setSelection(null);
        return;
      }
      const side = view === "file" ? "additions" : (range.side ?? "additions");
      const text = side === "deletions" ? oldText : newText;
      if (text === undefined) {
        setSelection(null);
        return;
      }
      const start = Math.min(range.start, range.end),
        end = Math.max(range.start, range.end);
      setSelection({
        path,
        view,
        side,
        start,
        end,
        quote: quoteLines(text, start, end),
      });
    },
    [review],
  );
  const annotations = useCallback(
    (
      path: string,
      view: Target["view"],
      oldText: string | undefined,
      newText: string | undefined,
    ): DiffLineAnnotation<ReviewMark>[] => {
      const saved = (review?.comments ?? [])
        .filter(
          (c) => c.path === path && c.view === view && c.id !== editor?.id,
        )
        .map(
          (comment): DiffLineAnnotation<ReviewMark> => ({
            side: comment.side,
            lineNumber: comment.end,
            metadata: {
              kind: "comment",
              comment,
              outdated: outdated(
                comment,
                comment.side === "deletions" ? oldText : newText,
              ),
            },
          }),
        );
      if (editor?.path === path && editor.view === view)
        saved.push({
          side: editor.side,
          lineNumber: editor.end,
          metadata: { kind: "editor" },
        });
      return saved;
    },
    [review?.comments, editor],
  );
  const renderAnnotation = (annotation: { metadata: ReviewMark }) => {
    const mark = annotation.metadata;
    if (mark.kind === "editor")
      return (
        editor && (
          <CommentEditor
            key={editor.id ?? `${editor.path}:${editor.start}-${editor.end}`}
            editor={editor}
            cancel={() => setEditor(null)}
            save={(text) => {
              if (editor.id) review?.update(editor.id, text);
              else
                review?.add({
                  ...editor,
                  id: uuidv7(),
                  text,
                  createdAt: Date.now(),
                });
              setEditor(null);
              setSelection(null);
            }}
          />
        )
      );
    return (
      <div className="flex flex-col gap-2 p-3 font-sans text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{commentLocation(mark.comment)}</span>
          {mark.outdated && <Badge variant="secondary">Outdated</Badge>}
        </div>
        <p className="whitespace-pre-wrap break-words">{mark.comment.text}</p>
        <div className="flex gap-2">
          <Button
            variant="outline"
            className="min-h-11"
            onClick={() => setEditor({ ...mark.comment })}
          >
            Edit
          </Button>
          <Button
            variant="ghost"
            className="min-h-11"
            onClick={() => review?.remove(mark.comment.id)}
          >
            Delete
          </Button>
        </div>
      </div>
    );
  };
  const allowed =
    selection &&
    selection.end - selection.start < MAX_COMMENT_LINES &&
    selection.quote.length <= MAX_QUOTE_CHARS;
  const bar = selection && !editor && (
    <div className="shrink-0 border-t bg-background p-2">
      <Button
        className="min-h-11 w-full"
        disabled={!allowed}
        onClick={() => setEditor({ ...selection, text: "" })}
      >
        {allowed
          ? `Comment on lines ${selection.start}–${selection.end}`
          : `Select up to ${MAX_COMMENT_LINES} lines (${MAX_QUOTE_CHARS.toLocaleString()} characters)`}
      </Button>
    </div>
  );
  return { enabled: !!review, select, annotations, renderAnnotation, bar };
}
