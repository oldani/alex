import type { ReviewComment } from "@plugins/chat/contract";
import type { CheckoutFiles } from "@/data/checkout";

/** `path:start`, or `path:start-end` for several lines. */
export function commentLocation(
  comment: Pick<ReviewComment, "path" | "start" | "end">,
) {
  return `${comment.path}:${comment.start}${comment.start === comment.end ? "" : `-${comment.end}`}`;
}

const linesOf = (text: string) => text.split(/\r?\n/);

/** Lines `start` to `end` (1-based, inclusive) of `text`. */
export const quoteLines = (text: string, start: number, end: number) =>
  linesOf(text)
    .slice(start - 1, end)
    .join("\n");

/** The most a comment quotes: `reviewComment.quote`'s limit. */
export const MAX_QUOTE = 8000;
/** The longest message the server takes. */
export const MAX_MESSAGE = 1_000_000;

/**
 * Where a comment's lines are in `text` now: where they were if they're still there, else the nearest place its quote
 * appears as whole lines; `null` once they're gone (outdated). A commit never changes, so its comments never move.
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

/** A fence's language for a path, from its extension; empty when unknown. */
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

function placeOf(comment: ReviewComment) {
  if (comment.view === "file") return "file";
  if (comment.commit) return `commit ${comment.commit.slice(0, 7)}`;
  return comment.stage === "staged" ? "uncommitted, staged" : "uncommitted";
}

// The block's wording is shared with apps/web: both write it, and both fold it in the transcript.
const OPEN = "<review-comments>";
const CLOSE = "</review-comments>";
const INTRO =
  "Review comments on files in this folder. Address each one; a comment without a note is context.";

/** One comment as a sent message carries it. */
export type SentComment = {
  location: string;
  /** What follows the location in parentheses. */
  place: string;
  quote: string;
  note: string;
};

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

/** The message that carries `comments`: what the owner typed, then the block. `outdated`: IDs whose lines are gone. */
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

function headingAt(lines: readonly string[], at: number, index: number) {
  const head = /^(\d+)\. (.+) \(([^()]*)\)$/.exec(lines[at] ?? "");
  const fence = /^(`{3,})/.exec(lines[at + 1] ?? "")?.[1];
  if (!head || !fence || Number(head[1]) !== index + 1) return null;
  return { location: head[2] ?? "", place: head[3] ?? "", fence };
}

/**
 * A message's text before its block, and the block's comments; `null` without one, or when the block isn't exactly
 * what `commentsMessage` writes for what was parsed (the transcript then shows the text as it is).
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

/** Whether a comment is on lines a new worktree won't have: an uncommitted diff, or a file with uncommitted changes. */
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

/**
 * The IDs of comments whose lines are gone from where they were made, read from the folder now. A comment whose
 * source can't be read counts as current: its quote still gives the agent the context.
 */
export async function outdatedComments(
  folder: Pick<CheckoutFiles, "read" | "diff">,
  comments: readonly ReviewComment[],
): Promise<ReadonlySet<string>> {
  const outdated = new Set<string>();
  await Promise.all(
    comments.map(async (comment) => {
      if (comment.commit) return;
      try {
        const side =
          comment.view === "file"
            ? await folder.read(comment.path)
            : await folder
                .diff({
                  path: comment.path,
                  ...(comment.stage ? { stage: comment.stage } : {}),
                })
                .then((diff) =>
                  comment.side === "deletions" ? diff.old : diff.new,
                );
        if (side.kind !== "text" || !anchor(comment, side.text))
          outdated.add(comment.id);
      } catch {
        // Unreadable: sent as it is.
      }
    }),
  );
  return outdated;
}

/**
 * The message every send takes to the server: what the owner typed, then `comments` in their block, each marked
 * outdated once its lines are gone from `folder`. Refused, with what to remove, when it's over the server's limit.
 * A folder read after a switch is refused, and its comments count as current: they still carry their quotes.
 */
export async function prepareMessage(
  typed: string,
  comments: readonly ReviewComment[],
  folder: Pick<CheckoutFiles, "read" | "diff">,
): Promise<{ ok: true; content: string } | { ok: false; message: string }> {
  const outdated = comments.length
    ? await outdatedComments(folder, comments)
    : undefined;
  const content = commentsMessage(typed, comments, outdated);
  const over = content.length - MAX_MESSAGE;
  if (over <= 0) return { ok: true, content };
  return {
    ok: false,
    message: `This message is ${over.toLocaleString()} characters too long. ${comments.length ? "Remove some comments or shorten them." : "Shorten it, or attach the text as a file."}`,
  };
}

/** Where a comment was made, to open it there again in the panel. */
export function commentView(comment: ReviewComment):
  | { kind: "file"; path: string }
  | {
      kind: "diff";
      path: string;
      stage?: "staged" | "unstaged";
      commit?: string;
    } {
  if (comment.view === "file") return { kind: "file", path: comment.path };
  return {
    kind: "diff",
    path: comment.path,
    ...(comment.commit ? { commit: comment.commit } : {}),
    ...(!comment.commit && comment.stage ? { stage: comment.stage } : {}),
  };
}
