/**
 * Ported from pi (https://github.com/earendil-works/pi), packages/coding-agent/src/core/prompt-templates.ts.
 * MIT License, Copyright (c) 2025 Mario Zechner.
 *
 * Alex loads templates from fixed directories (no explicit paths) and reports collisions like pi's resource loader.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { parseFrontmatter } from "./frontmatter.js";
import type { Diagnostic, Track } from "./types.js";

export type PromptTemplate = {
  name: string;
  description: string;
  argumentHint?: string;
  content: string;
  filePath: string;
  scope: "global" | "project";
};

/** Parse command arguments respecting quoted strings (bash-style). */
export function parseCommandArgs(argsString: string): string[] {
  const args: string[] = [];
  let current = "";
  // Tracks whether a token has started, so quoted empty strings ("" or '') are kept as arguments
  let hasToken = false;
  let inQuote: string | null = null;
  // Where the open quote started, so an unclosed quote can be re-read as literal text
  let quoteStart = 0;

  for (let i = 0; i < argsString.length; i++) {
    const char = argsString[i] as string;
    if (inQuote) {
      if (char === "\\" && argsString[i + 1] === inQuote) {
        // A backslash before the open quote's character keeps it as text
        current += inQuote;
        i++;
      } else if (char === inQuote) {
        inQuote = null;
      } else {
        current += char;
      }
    } else if ((char === '"' || char === "'") && !hasToken) {
      // Quotes only open at the start of an argument, so apostrophes inside words stay literal
      inQuote = char;
      quoteStart = i;
      hasToken = true;
    } else if (/\s/.test(char)) {
      if (hasToken) {
        args.push(current);
        current = "";
        hasToken = false;
      }
    } else {
      current += char;
      hasToken = true;
    }

    if (inQuote && i === argsString.length - 1) {
      // Unclosed quote: keep the quote character as text and parse the rest normally
      inQuote = null;
      current = argsString[quoteStart] as string;
      i = quoteStart;
    }
  }
  if (hasToken) args.push(current);
  return args;
}

/**
 * Substitute argument placeholders: `$1`, `$@`/`$ARGUMENTS`, `${N:-default}`, `${@:-default}`,
 * `${@:N}`, `${@:N:L}`. Values are not substituted recursively.
 */
export function substituteArgs(content: string, args: string[]): string {
  const allArgs = args.join(" ");
  return content.replace(
    /\$\{(\d+|ARGUMENTS|@):-([^}]*)\}|\$\{@:(\d+)(?::(\d+))?\}|\$(ARGUMENTS|@|\d+)/g,
    (
      _match,
      defaultTarget?: string,
      defaultValue?: string,
      sliceStart?: string,
      sliceLength?: string,
      simple?: string,
    ) => {
      if (defaultTarget) {
        const value =
          defaultTarget === "@" || defaultTarget === "ARGUMENTS"
            ? allArgs
            : args[Number.parseInt(defaultTarget, 10) - 1];
        return value ? value : (defaultValue ?? "");
      }
      if (sliceStart) {
        // Treat 0 as 1 (bash convention: args start at 1)
        const start = Math.max(0, Number.parseInt(sliceStart, 10) - 1);
        if (sliceLength) {
          const length = Number.parseInt(sliceLength, 10);
          return args.slice(start, start + length).join(" ");
        }
        return args.slice(start).join(" ");
      }
      if (simple === "ARGUMENTS" || simple === "@") return allArgs;
      return args[Number.parseInt(simple ?? "", 10) - 1] ?? "";
    },
  );
}

function loadTemplateFromFile(
  filePath: string,
  scope: PromptTemplate["scope"],
): { template: PromptTemplate | null; diagnostics: Diagnostic[] } {
  let rawContent: string;
  try {
    rawContent = readFileSync(filePath, "utf-8");
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "failed to read prompt template file";
    return { template: null, diagnostics: [{ message, path: filePath }] };
  }
  let frontmatter: Record<string, unknown>;
  let body: string;
  try {
    ({ frontmatter, body } = parseFrontmatter(rawContent));
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "failed to parse prompt template file";
    return { template: null, diagnostics: [{ message, path: filePath }] };
  }
  const name = basename(filePath).replace(/\.md$/, "");
  // Description from frontmatter or the first non-empty line
  let description =
    typeof frontmatter.description === "string" ? frontmatter.description : "";
  if (!description) {
    const firstLine = body.split("\n").find((line) => line.trim());
    if (firstLine) {
      description = firstLine.slice(0, 60);
      if (firstLine.length > 60) description += "...";
    }
  }
  const argumentHint =
    typeof frontmatter["argument-hint"] === "string"
      ? frontmatter["argument-hint"]
      : undefined;
  return {
    template: {
      name,
      description,
      ...(argumentHint ? { argumentHint } : {}),
      content: body,
      filePath,
      scope,
    },
    diagnostics: [],
  };
}

/** Scan a directory for .md files (non-recursive) and load them as prompt templates. */
export function loadTemplatesFromDir(
  dir: string,
  scope: PromptTemplate["scope"],
  track: Track = () => {},
): { templates: PromptTemplate[]; diagnostics: Diagnostic[] } {
  const templates: PromptTemplate[] = [];
  const diagnostics: Diagnostic[] = [];
  track(dir);
  if (!existsSync(dir)) return { templates, diagnostics };
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const fullPath = join(dir, entry.name);
      let isFile = entry.isFile();
      if (entry.isSymbolicLink()) {
        try {
          isFile = statSync(fullPath).isFile();
        } catch {
          continue; // Broken symlink
        }
      }
      if (isFile && entry.name.endsWith(".md")) {
        track(fullPath);
        const result = loadTemplateFromFile(fullPath, scope);
        if (result.template) templates.push(result.template);
        diagnostics.push(...result.diagnostics);
      }
    }
  } catch {
    // Unreadable directory: no templates.
  }
  return { templates, diagnostics };
}

/** The first template of each name wins; later ones are reported, as pi's resource loader does. */
export function dedupeTemplates(templates: PromptTemplate[]) {
  const seen = new Map<string, PromptTemplate>();
  const diagnostics: Diagnostic[] = [];
  for (const template of templates) {
    const existing = seen.get(template.name);
    if (existing)
      diagnostics.push({
        message: `name "/${template.name}" collision; using ${existing.filePath}`,
        path: template.filePath,
      });
    else seen.set(template.name, template);
  }
  return { templates: [...seen.values()], diagnostics };
}

/** The expanded template, or `undefined` when `text` names no template. */
export function expandPromptTemplate(
  text: string,
  templates: readonly PromptTemplate[],
): string | undefined {
  if (!text.startsWith("/")) return undefined;
  const match = text.match(/^\/([^\s]+)(?:\s+([\s\S]*))?$/);
  if (!match) return undefined;
  const template = templates.find((t) => t.name === match[1]);
  if (!template) return undefined;
  return substituteArgs(template.content, parseCommandArgs(match[2] ?? ""));
}
