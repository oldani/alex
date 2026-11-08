/**
 * Ported from pi (https://github.com/earendil-works/pi), packages/coding-agent/src/utils/frontmatter.ts.
 * MIT License, Copyright (c) 2025 Mario Zechner.
 */
import { parse } from "yaml";

export function stripBom(content: string) {
  return content.startsWith("\uFEFF") ? content.slice(1) : content;
}

const normalizeNewlines = (value: string) =>
  value.replace(/\r\n/g, "\n").replace(/\r/g, "\n");

function extractFrontmatter(content: string) {
  const normalized = normalizeNewlines(stripBom(content));
  if (!normalized.startsWith("---"))
    return { yamlString: null, body: normalized };
  const endIndex = normalized.indexOf("\n---", 3);
  if (endIndex === -1) return { yamlString: null, body: normalized };
  return {
    yamlString: normalized.slice(4, endIndex),
    body: normalized.slice(endIndex + 4).trim(),
  };
}

/** Throws on invalid YAML. A missing or unterminated block yields `{}` and the whole text. */
export function parseFrontmatter(content: string): {
  frontmatter: Record<string, unknown>;
  body: string;
} {
  const { yamlString, body } = extractFrontmatter(content);
  if (!yamlString) return { frontmatter: {}, body };
  const parsed: unknown = parse(yamlString);
  const frontmatter =
    parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  return { frontmatter, body };
}

export const stripFrontmatter = (content: string) =>
  parseFrontmatter(content).body;
