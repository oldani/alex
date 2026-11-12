/**
 * `@` references and `/` commands in the composer text, following pi's editor autocomplete
 * (packages/tui/src/autocomplete.ts, MIT License, Copyright (c) 2025 Mario Zechner): a reference starts at a word
 * boundary, is quoted when its path has spaces (`@"my file.ts"`), and stays plain text in the message.
 */
import type { FileSuggestion } from "@plugins/projects/contract";

const PATH_DELIMITERS = new Set([" ", "\t", "\n", '"', "'", "="]);
// CJK letters stay part of words and paths; only punctuation separates prose from completions.
const CJK_PUNCTUATION =
  /(?:(?=\p{Punctuation})[\p{Script_Extensions=Han}\p{Script_Extensions=Hiragana}\p{Script_Extensions=Katakana}\p{Script_Extensions=Hangul}\p{Script_Extensions=Bopomofo}]|[，．：；！？（）［］｛｝“”‘’…—])/u;
const SEPARATOR = new RegExp(`(?:\\s|${CJK_PUNCTUATION.source})`, "u");
// Opening wrappers that may precede a path in prose, mapped to their closer.
const PATH_WRAPPERS: Record<string, string> = {
  "(": ")",
  "[": "]",
  "{": "}",
  "<": ">",
  "`": "`",
};

const isDelimiter = (char: string) =>
  PATH_DELIMITERS.has(char) || SEPARATOR.test(char);

/** Whether a token starting at `index` starts a word (wrappers like `(` may precede it). */
function isTokenStart(text: string, index: number) {
  let start = index;
  while (start > 0 && PATH_WRAPPERS[text[start - 1] as string]) start -= 1;
  return start === 0 || isDelimiter(text[start - 1] as string);
}

function unclosedQuoteStart(text: string) {
  let start: number | null = null;
  for (let i = 0; i < text.length; i++)
    if (text[i] === '"') start = start === null ? i : null;
  return start;
}

/** Strip opening wrappers before a path, unless the token also closes them (`app/[slug]/pa`). */
function leadingWrappers(token: string) {
  let count = 0;
  while (count < token.length) {
    const closer = PATH_WRAPPERS[token[count] as string];
    if (!closer || token.includes(closer, count + 1)) break;
    count++;
  }
  return count;
}

/** The `@` reference being typed before `cursor`: where it starts, the path typed so far, and whether it's quoted. */
export type AtToken = { start: number; query: string; quoted: boolean };

export function atToken(text: string, cursor: number): AtToken | undefined {
  const before = text.slice(0, cursor);
  const quote = unclosedQuoteStart(before);
  if (
    quote !== null &&
    quote > 0 &&
    before[quote - 1] === "@" &&
    isTokenStart(before, quote - 1)
  )
    return { start: quote - 1, query: before.slice(quote + 1), quoted: true };
  let last = -1;
  for (let i = 0; i < before.length; i++)
    if (isDelimiter(before[i] as string)) last = i;
  const raw = before.slice(last + 1);
  const start = last + 1 + leadingWrappers(raw);
  if (before[start] !== "@") return undefined;
  return { start, query: before.slice(start + 1), quoted: false };
}

/**
 * Replaces the token with the chosen path. A file gets a trailing space; a directory doesn't, so completion can go
 * on inside it (with the cursor before a closing quote).
 */
export function applyFileCompletion(
  text: string,
  cursor: number,
  token: AtToken,
  item: FileSuggestion,
) {
  const directory = item.kind === "directory";
  const quoted = token.quoted || SEPARATOR.test(item.path);
  const value = quoted ? `@"${item.path}"` : `@${item.path}`;
  let after = text.slice(cursor);
  if (quoted && after.startsWith('"')) after = after.slice(1);
  const suffix = directory ? "" : " ";
  return {
    text: text.slice(0, token.start) + value + suffix + after,
    cursor:
      token.start +
      (directory && quoted ? value.length - 1 : value.length) +
      suffix.length,
  };
}

/** The text split into plain runs and `@` references, for highlighting references as chips. */
export function referenceSegments(text: string) {
  const segments: { text: string; reference: boolean }[] = [];
  const pattern = /@"[^"\n]+"|@[^\s"'=]+/gu;
  let at = 0;
  for (const match of text.matchAll(pattern)) {
    const index = match.index;
    if (!isTokenStart(text, index)) continue;
    if (index > at)
      segments.push({ text: text.slice(at, index), reference: false });
    segments.push({ text: match[0], reference: true });
    at = index + match[0].length;
  }
  if (at < text.length)
    segments.push({ text: text.slice(at), reference: false });
  return segments;
}

/** The command name being typed: the message starts with `/` and the cursor is still in its first word. */
export function slashQuery(text: string, cursor: number) {
  if (!text.startsWith("/")) return undefined;
  const before = text.slice(0, cursor);
  return /\s/.test(before) ? undefined : before.slice(1);
}

/** `/name args` as its name and trimmed arguments. */
export function parseSlash(text: string) {
  const match = text.match(/^\/(\S+)(?:\s+([\s\S]*))?$/);
  return match
    ? { name: match[1] as string, args: (match[2] ?? "").trim() }
    : undefined;
}
