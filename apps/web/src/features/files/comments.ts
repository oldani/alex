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

/** The longest message the server takes (`contentSchema`). */
export const MAX_MESSAGE = 1_000_000;
/** Comments to send with a message, and those whose lines are gone. */
export type SentComments = {
  comments: readonly ReviewComment[];
  outdated: ReadonlySet<string>;
};
const LANGUAGES: Record<string, string> = {
  ts: "ts",
  tsx: "tsx",
  js: "js",
  jsx: "jsx",
  mjs: "js",
  cjs: "js",
  json: "json",
  md: "md",
  py: "py",
  rb: "rb",
  go: "go",
  rs: "rs",
  java: "java",
  kt: "kt",
  swift: "swift",
  c: "c",
  h: "c",
  cpp: "cpp",
  cs: "cs",
  css: "css",
  scss: "scss",
  html: "html",
  sh: "sh",
  bash: "bash",
  yml: "yaml",
  yaml: "yaml",
  toml: "toml",
  sql: "sql",
};
/** The fence language for a path, from its extension; empty when unknown. */
function languageOf(path: string) {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return dot > 0 ? (LANGUAGES[name.slice(dot + 1).toLowerCase()] ?? "") : "";
}
/** One more backtick than the longest run in `text`, and at least three. */
function fenceFor(text: string) {
  const longest = Math.max(
    0,
    ...[...text.matchAll(/`+/g)].map((match) => match[0].length),
  );
  return "`".repeat(Math.max(3, longest + 1));
}
/** Where the comment's lines were read: `file`, `uncommitted`, `uncommitted, staged`, or `commit <id>`. */
function placeOf(comment: ReviewComment) {
  if (comment.view === "file") return "file";
  if (comment.commit) return `commit ${comment.commit.slice(0, 7)}`;
  return comment.stage === "staged" ? "uncommitted, staged" : "uncommitted";
}
const OPEN = "<review-comments>";
const CLOSE = "</review-comments>";
const INTRO =
  "Review comments on files in this folder. Address each one; a comment without a note is context.";
/** One comment as a message carries it. */
export type SentComment = {
  location: string;
  /** What follows the location in parentheses. */
  place: string;
  quote: string;
  note: string;
};
/** `path:lines`'s path, for the fence language. */
const pathOf = (location: string) =>
  location.slice(0, location.lastIndexOf(":"));
function formatComment(index: number, comment: SentComment) {
  const fence = fenceFor(comment.quote);
  return [
    `${index + 1}. ${comment.location} (${comment.place})`,
    `${fence}${languageOf(pathOf(comment.location))}`,
    comment.quote,
    fence,
    ...(comment.note ? [comment.note] : []),
  ].join("\n");
}
const blockOf = (comments: readonly SentComment[]) =>
  [
    OPEN,
    INTRO,
    "",
    comments.map((c, i) => formatComment(i, c)).join("\n\n"),
    CLOSE,
  ].join("\n");
/**
 * The message that carries `comments`: what the owner typed, then a `<review-comments>` block with each comment's
 * location, its quote in a fence, and its note. `outdated`: the IDs whose lines are gone.
 */
export function commentsMessage(
  typed: string,
  comments: readonly ReviewComment[],
  outdated: ReadonlySet<string> = new Set(),
): string {
  if (!comments.length) return typed;
  const sorted = [...comments].sort(
    (a, b) =>
      (a.path < b.path ? -1 : a.path > b.path ? 1 : 0) || a.start - b.start,
  );
  const block = blockOf(
    sorted.map((c) => ({
      location: commentLocation(c),
      place: [
        placeOf(c),
        ...(c.side === "deletions" ? ["removed lines"] : []),
        ...(outdated.has(c.id) ? ["outdated"] : []),
      ].join(", "),
      quote: c.quote,
      note: c.text.trim(),
    })),
  );
  return typed.trim() ? `${typed.trimEnd()}\n\n${block}` : block;
}
/** Whether `lines[at]` starts comment `index` (0-based): its numbered heading, then its quote's fence. */
function headingAt(lines: readonly string[], at: number, index: number) {
  const head = /^(\d+)\. (.+) \(([^()]*)\)$/.exec(lines[at] ?? "");
  const fence = /^(`{3,})/.exec(lines[at + 1] ?? "")?.[1];
  if (!head || !fence || Number(head[1]) !== index + 1) return null;
  return { location: head[2] ?? "", place: head[3] ?? "", fence };
}
/**
 * A message's text before its `<review-comments>` block, and the block's comments; `null` without a block, or when
 * the block isn't exactly what `commentsMessage` writes for what was parsed (the transcript then shows the text as
 * it is). A comment's note ends only where the next numbered heading and its fence begin.
 */
export function splitComments(
  text: string,
): { before: string; comments: SentComment[] } | null {
  const open = text.indexOf(`${OPEN}\n`);
  const close = text.lastIndexOf(CLOSE);
  if (open < 0 || close < open) return null;
  const lines = text.slice(open, close + CLOSE.length).split("\n");
  const comments: SentComment[] = [];
  let i = 3;
  for (;;) {
    const head = headingAt(lines, i, comments.length);
    if (!head) break;
    let end = i + 2;
    while (end < lines.length && lines[end] !== head.fence) end++;
    const quote = lines.slice(i + 2, end).join("\n");
    let next = end + 1;
    const note: string[] = [];
    while (
      next < lines.length - 1 &&
      !(lines[next] === "" && headingAt(lines, next + 1, comments.length + 1))
    )
      note.push(lines[next++] ?? "");
    comments.push({
      location: head.location,
      place: head.place,
      quote,
      note: note.join("\n"),
    });
    i = next + 1;
  }
  const block = text.slice(open, close + CLOSE.length);
  if (!comments.length || blockOf(comments) !== block) return null;
  return { before: text.slice(0, open).trimEnd(), comments };
}
/**
 * Whether some comment is on lines a new worktree won't have: on an uncommitted diff, or on a file view of a path that
 * has uncommitted changes.
 */
export function onUncommitted(
  comments: readonly ReviewComment[],
  changes: readonly { path: string }[],
) {
  const changed = new Set(changes.map((c) => c.path));
  return comments.some(
    (c) =>
      (c.view === "diff" && c.commit === null) ||
      (c.view === "file" && changed.has(c.path)),
  );
}
