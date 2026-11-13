// Adapted from pi/apps/p2/plugins/workspace/file.tsx (MIT).
import type { ReviewComment } from "@plugins/chat/contract";
export function commentLocation(
  comment: Pick<ReviewComment, "path" | "start" | "end">,
) {
  return `${comment.path}:${comment.start}${comment.start === comment.end ? "" : `-${comment.end}`}`;
}
export function reviewMessage(
  text: string,
  comments: readonly ReviewComment[],
): string {
  if (!comments.length) return text;
  const sorted = [...comments].sort(
    (a, b) => a.path.localeCompare(b.path) || a.start - b.start,
  );
  const review = [
    "Review comments:",
    ...sorted.map(
      (c) =>
        `\n${commentLocation(c)}${c.side === "deletions" ? " (removed lines)" : ""}\n${c.quote
          .split("\n")
          .map((line) => `> ${line}`)
          .join("\n")}\n${c.text.trim()}`,
    ),
  ].join("\n");
  return text.trim() ? `${text}\n\n${review}` : review;
}
export function quoteLines(text: string, start: number, end: number) {
  return text
    .split(/\r?\n/)
    .slice(start - 1, end)
    .join("\n");
}
export function outdated(comment: ReviewComment, text: string | undefined) {
  return (
    text !== undefined &&
    quoteLines(text, comment.start, comment.end) !== comment.quote
  );
}
