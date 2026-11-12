/** Match markers in a search snippet (the server's FTS `snippet()` markers): text, never HTML. */
const START = "\u0002";
const END = "\u0003";

/** A snippet split into plain and matched runs (`at`: the run's offset, a stable key), for `<mark>` as text. */
export function snippetParts(snippet: string) {
  const parts: { text: string; match: boolean; at: number }[] = [];
  let match = false;
  let text = "";
  let at = 0;
  let offset = 0;
  for (const char of snippet) {
    if (char === START || char === END) {
      if (text) parts.push({ text, match, at });
      text = "";
      match = char === START;
      at = offset + 1;
    } else text += char;
    offset++;
  }
  if (text) parts.push({ text, match, at });
  return parts;
}
