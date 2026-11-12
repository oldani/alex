// Adapted from pi/apps/p2/plugins/search/query.ts (MIT).
// A keyword query as an FTS5 MATCH expression, built here and never taken as raw FTS syntax. Every term is required.
// `"…"` is a phrase; a term with punctuation (`tx.draft`) becomes the phrase of its words (`"tx draft"`), as the index's
// tokenizer splits it. The last term is a prefix, so results follow typing.

/** Characters that are part of a word for the index's tokenizer (unicode61): letters, digits, and marks. */
const WORD = /[\p{L}\p{N}\p{M}_]+/gu;

const words = (text: string): string[] => text.match(WORD) ?? [];

/** A quoted FTS5 string (a phrase of `parts`). */
const phrase = (parts: readonly string[]) =>
  `"${parts.join(" ").replaceAll('"', '""')}"`;

/** The MATCH expression for `query`, or undefined when it has no searchable word. */
export function ftsQuery(query: string): string | undefined {
  const terms: { text: string; quoted: boolean }[] = [];
  for (const match of query.matchAll(/"([^"]*)"|(\S+)/g)) {
    const [, quoted, bare] = match;
    const parts = words(quoted ?? bare ?? "");
    if (parts.length)
      terms.push({ text: phrase(parts), quoted: quoted !== undefined });
  }
  const last = terms.at(-1);
  if (!last) return undefined;
  // A quoted phrase is exact; a bare last word matches as typed so far.
  return terms
    .map((term) =>
      term === last && !term.quoted ? `${term.text}*` : term.text,
    )
    .join(" AND ");
}
