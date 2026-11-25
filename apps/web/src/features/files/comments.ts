import type { ReviewComment } from "@plugins/chat/contract";

/** `path:start`, or `path:start-end` for several lines. */
export function commentLocation(
  comment: Pick<ReviewComment, "path" | "start" | "end">,
) {
  return `${comment.path}:${comment.start}${comment.start === comment.end ? "" : `-${comment.end}`}`;
}
const linesOf = (text: string) => text.split(/\r?\n/);
/** Lines `start` to `end` (1-based, inclusive) of `text`. */
export function quoteLines(text: string, start: number, end: number) {
  return linesOf(text)
    .slice(start - 1, end)
    .join("\n");
}
/**
 * Where a comment's lines are in `text` now: where they were if they are still there, otherwise the place its quote
 * appears (as whole lines) nearest to where it was. `null`: the lines are gone (outdated). A commit never changes, so
 * a comment on one never moves.
 */
export function anchor(
  comment: Pick<ReviewComment, "start" | "end" | "quote" | "commit">,
  text: string,
): { start: number; end: number } | null {
  const { start, end } = comment;
  if (comment.commit) return { start, end };
  const lines = linesOf(text);
  const quote = comment.quote.split("\n");
  const at = (index: number) =>
    quote.every((line, offset) => lines[index + offset] === line);
  if (end - start + 1 === quote.length && at(start - 1)) return { start, end };
  let best: number | null = null;
  for (let index = 0; index + quote.length <= lines.length; index++)
    if (
      at(index) &&
      (best === null ||
        Math.abs(index - (start - 1)) < Math.abs(best - (start - 1)))
    )
      best = index;
  return best === null ? null : { start: best + 1, end: best + quote.length };
}
