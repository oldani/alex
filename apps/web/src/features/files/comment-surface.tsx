// Interaction adapted from this repository's earlier review surface (6be4ca4).
import { type ReactNode, useCallback, useId, useMemo, useState } from "react";
import type { DiffLineAnnotation, SelectedLineRange } from "@pierre/diffs";
import type { Stage } from "@plugins/files/contract";
import type { ReviewComment } from "@plugins/chat/contract";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { uuidv7 } from "@/lib/ids";
import { useComments } from "./comments-context";
import { anchor, commentLocation, quoteLines } from "./comments";

/** Where the shown lines come from; comments made here keep it. */
export type CommentPlace = {
  path: string;
  view: ReviewComment["view"];
  stage: Stage | null;
  commit: string | null;
};
type Range = Pick<ReviewComment, "side" | "start" | "end">;
export type CommentMark =
  | { kind: "draft" }
  | { kind: "comment"; comment: ReviewComment };
const MAX_QUOTE = 8000;

/** A comment's text box: Comment (or Save), Cite for a new one, and Cancel. Escape cancels; ⌘/Ctrl+Enter saves. */
function CommentEditor({
  label,
  initial,
  editing,
  tooLong,
  save,
  cancel,
}: {
  label: string;
  initial: string;
  editing: boolean;
  tooLong: boolean;
  save: (text: string) => void;
  cancel: () => void;
}) {
  const [text, setText] = useState(initial);
  const id = useId();
  const ready = !tooLong && text.trim() !== "";
  return (
    <div className="flex flex-col gap-2 p-3 font-sans">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <Textarea
        id={id}
        aria-label="Comment"
        className="min-h-20 text-base"
        maxLength={4000}
        value={text}
        autoFocus
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            cancel();
          } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            if (ready) save(text);
          }
        }}
      />
      {tooLong && (
        <p className="text-xs text-destructive">
          Select fewer lines: a comment quotes at most 8,000 characters.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          className="pointer-coarse:min-h-11"
          disabled={!ready}
          onClick={() => save(text)}
        >
          {editing ? "Save" : "Comment"}
        </Button>
        {!editing && (
          <Button
            size="sm"
            variant="outline"
            className="pointer-coarse:min-h-11"
            disabled={tooLong}
            onClick={() => save("")}
          >
            Cite
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          className="pointer-coarse:min-h-11"
          onClick={cancel}
        >
          Cancel
        </Button>
      </div>
    </div>
  );
}
function SavedComment({
  comment,
  outdated,
  edit,
  remove,
}: {
  comment: ReviewComment;
  outdated: boolean;
  edit: () => void;
  remove: () => void;
}) {
  return (
    <div className="flex flex-col gap-2 p-3 font-sans text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{commentLocation(comment)}</span>
        {outdated && <Badge variant="secondary">Outdated</Badge>}
      </div>
      {outdated && (
        <pre className="max-h-32 overflow-auto rounded-md bg-muted p-2 text-xs whitespace-pre-wrap">
          {comment.quote}
        </pre>
      )}
      <p className="break-words whitespace-pre-wrap">
        {comment.text || (
          <span className="text-muted-foreground italic">Cited</span>
        )}
      </p>
      <div className="flex gap-2">
        <Button
          size="sm"
          variant="outline"
          className="pointer-coarse:min-h-11"
          onClick={edit}
        >
          Edit
        </Button>
        <Button
          size="sm"
          variant="ghost"
          className="pointer-coarse:min-h-11"
          onClick={remove}
        >
          Delete
        </Button>
      </div>
    </div>
  );
}
/**
 * Comments on the lines of one file or diff: a gutter button or a finished selection opens a draft at the range's
 * last line, saved comments show where their lines are now, and comments whose lines are gone list above the code.
 * `oldText` and `newText` are the shown sides' text (a file has only `newText`).
 */
export function useCommentSurface(
  place: CommentPlace,
  oldText: string | undefined,
  newText: string | undefined,
) {
  const comments = useComments();
  const [draft, setDraft] = useState<(Range & { quote: string }) | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const textOf = useCallback(
    (side: ReviewComment["side"]) => (side === "deletions" ? oldText : newText),
    [oldText, newText],
  );
  const open = useCallback(
    (range: SelectedLineRange | null) => {
      if (
        !range ||
        (range.endSide && range.side && range.endSide !== range.side)
      )
        return;
      const side =
        place.view === "file" ? "additions" : (range.side ?? "additions");
      const text = textOf(side);
      if (text === undefined) return;
      const start = Math.min(range.start, range.end);
      const end = Math.max(range.start, range.end);
      setEditing(null);
      setDraft({ side, start, end, quote: quoteLines(text, start, end) });
    },
    [place.view, textOf],
  );
  const mine = useMemo(
    () =>
      (comments?.comments ?? []).filter(
        (c) =>
          c.path === place.path &&
          c.view === place.view &&
          c.stage === place.stage &&
          c.commit === place.commit,
      ),
    [comments?.comments, place],
  );
  const placed = useMemo(
    () =>
      mine.map((comment) => {
        const text = textOf(comment.side);
        return {
          comment,
          at: text === undefined ? null : anchor(comment, text),
        };
      }),
    [mine, textOf],
  );
  const lineAnnotations = useMemo(() => {
    const marks: DiffLineAnnotation<CommentMark>[] = [];
    for (const { comment, at } of placed)
      if (at)
        marks.push({
          side: comment.side,
          lineNumber: at.end,
          metadata: { kind: "comment", comment },
        });
    if (draft)
      marks.push({
        side: draft.side,
        lineNumber: draft.end,
        metadata: { kind: "draft" },
      });
    return marks;
  }, [placed, draft]);
  const renderComment = (comment: ReviewComment, outdated: boolean) =>
    editing === comment.id ? (
      <CommentEditor
        key={comment.id}
        label={`Edit comment on ${commentLocation(comment)}`}
        initial={comment.text}
        editing
        tooLong={false}
        cancel={() => setEditing(null)}
        save={(text) => {
          comments?.update(comment.id, text);
          setEditing(null);
        }}
      />
    ) : (
      <SavedComment
        key={comment.id}
        comment={comment}
        outdated={outdated}
        edit={() => {
          setDraft(null);
          setEditing(comment.id);
        }}
        remove={() => comments?.remove(comment.id)}
      />
    );
  const renderAnnotation = (annotation: {
    metadata: CommentMark;
  }): ReactNode => {
    const mark = annotation.metadata;
    if (mark.kind === "comment") return renderComment(mark.comment, false);
    if (!draft) return null;
    return (
      <CommentEditor
        key={`${draft.side}:${draft.start}-${draft.end}`}
        label={`Comment on ${commentLocation({ path: place.path, ...draft })}`}
        initial=""
        editing={false}
        tooLong={draft.quote.length > MAX_QUOTE}
        cancel={() => setDraft(null)}
        save={(text) => {
          comments?.add({
            id: uuidv7(),
            ...place,
            ...draft,
            text,
            createdAt: Date.now(),
          });
          setDraft(null);
        }}
      />
    );
  };
  const outdated = placed.filter((p) => !p.at).map((p) => p.comment);
  const above =
    outdated.length > 0 || comments?.error ? (
      <div className="flex flex-col divide-y border-b">
        {comments?.error && (
          <p role="alert" className="px-4 py-2 text-xs text-destructive">
            {comments.error}
          </p>
        )}
        {outdated.map((comment) => renderComment(comment, true))}
      </div>
    ) : null;
  return {
    enabled: comments !== null,
    options: comments
      ? {
          enableLineSelection: true,
          enableGutterUtility: true,
          onGutterUtilityClick: open,
          onLineSelectionEnd: open,
        }
      : {},
    selectedLines: draft
      ? { start: draft.start, end: draft.end, side: draft.side }
      : null,
    lineAnnotations,
    renderAnnotation,
    above,
  };
}
