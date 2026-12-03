// Copied from apps/web/src/features/voice/speech-text.ts.
import type { RootContent, Root } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";

export const DEFAULT_ANSWER = "Done. Check the screen.";
const LIMIT = 400;

function words(node: Root | RootContent): string {
  switch (node.type) {
    case "code":
    case "table":
    case "image":
    case "imageReference":
    case "html":
    case "footnoteDefinition":
    case "footnoteReference":
    case "definition":
    case "thematicBreak":
      return "";
    case "break":
      return " ";
    case "inlineCode":
    case "text":
      return node.value;
    case "heading":
    case "paragraph":
    case "listItem": {
      const value = node.children
        .map(words)
        .join(node.type === "listItem" ? " " : "")
        .trim();
      return value && !/[.!?:]$/.test(value) ? `${value}.` : value;
    }
    case "root":
    case "blockquote":
    case "list":
      return node.children.map(words).filter(Boolean).join(" ");
    default:
      return "children" in node ? node.children.map(words).join("") : "";
  }
}

export function speechText(source: string): string {
  const text = words(
    fromMarkdown(source, {
      extensions: [gfm()],
      mdastExtensions: [gfmFromMarkdown()],
    }),
  )
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= LIMIT) return text || DEFAULT_ANSWER;
  let end = LIMIT;
  for (const match of text.slice(0, LIMIT + 1).matchAll(/[.!?](?= )/g)) {
    if (match.index < LIMIT) end = match.index + 1;
  }
  const excerpt = text
    .slice(0, end)
    .replace(/[\uD800-\uDBFF]$/, "")
    .trimEnd();
  return `${excerpt} More on the screen.`;
}
