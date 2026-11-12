/**
 * Ported from pi (https://github.com/earendil-works/pi), packages/coding-agent/src/core/skills.ts, the skill
 * discovery in core/package-manager.ts (`collectSkillEntries`), and `_expandSkillCommand` in core/agent-session.ts.
 * MIT License, Copyright (c) 2025 Mario Zechner.
 *
 * Alex's skill folders are fixed: `<ALEX_HOME>/skills` uses pi's "pi" layout (loose `.md` files at its top level
 * count), `~/.agents/skills` and project `.agents/skills` use the Agent Skills layout (only below the root).
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";
import ignore from "ignore";
import { parseFrontmatter, stripFrontmatter } from "./frontmatter.js";
import type { Diagnostic, Track } from "./types.js";

/** Max name length per spec */
const MAX_NAME_LENGTH = 64;
/** Max description length per spec */
const MAX_DESCRIPTION_LENGTH = 1024;
const IGNORE_FILE_NAMES = [".gitignore", ".ignore", ".fdignore"];

export type SkillScope = "global" | "project";
export type Skill = {
  name: string;
  description: string;
  filePath: string;
  baseDir: string;
  scope: SkillScope;
  disableModelInvocation: boolean;
};
/** `pi`: loose `.md` files at the root are skills. `agents`: only `.md` files below the root. */
export type SkillLayout = "pi" | "agents";

type IgnoreMatcher = ReturnType<typeof ignore>;
const toPosixPath = (p: string) => p.split(sep).join("/");

function prefixIgnorePattern(line: string, prefix: string): string | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("#") && !trimmed.startsWith("\\#")) return null;
  let pattern = line;
  let negated = false;
  if (pattern.startsWith("!")) {
    negated = true;
    pattern = pattern.slice(1);
  } else if (pattern.startsWith("\\!")) {
    pattern = pattern.slice(1);
  }
  if (pattern.startsWith("/")) pattern = pattern.slice(1);
  const prefixed = prefix ? `${prefix}${pattern}` : pattern;
  return negated ? `!${prefixed}` : prefixed;
}

function addIgnoreRules(
  ig: IgnoreMatcher,
  dir: string,
  rootDir: string,
  track: Track,
) {
  const relativeDir = relative(rootDir, dir);
  const prefix = relativeDir ? `${toPosixPath(relativeDir)}/` : "";
  for (const filename of IGNORE_FILE_NAMES) {
    const ignorePath = join(dir, filename);
    track(ignorePath);
    if (!existsSync(ignorePath)) continue;
    try {
      const patterns = readFileSync(ignorePath, "utf-8")
        .split(/\r?\n/)
        .map((line) => prefixIgnorePattern(line, prefix))
        .filter((line): line is string => Boolean(line));
      if (patterns.length > 0) ig.add(patterns);
    } catch {
      // Unreadable ignore file: no rules from it.
    }
  }
}

/** Validate skill name per Agent Skills spec. */
function validateName(name: string): string[] {
  const errors: string[] = [];
  if (name.length > MAX_NAME_LENGTH)
    errors.push(`name exceeds ${MAX_NAME_LENGTH} characters (${name.length})`);
  if (!/^[a-z0-9-]+$/.test(name))
    errors.push(
      "name contains invalid characters (must be lowercase a-z, 0-9, hyphens only)",
    );
  if (name.startsWith("-") || name.endsWith("-"))
    errors.push("name must not start or end with a hyphen");
  if (name.includes("--"))
    errors.push("name must not contain consecutive hyphens");
  return errors;
}

/** Validate description per Agent Skills spec. */
function validateDescription(description: unknown): string[] {
  if (typeof description !== "string" || description.trim() === "")
    return ["description is required"];
  if (description.length > MAX_DESCRIPTION_LENGTH)
    return [
      `description exceeds ${MAX_DESCRIPTION_LENGTH} characters (${description.length})`,
    ];
  return [];
}

export function loadSkillFromFile(
  filePath: string,
  scope: SkillScope,
): { skill: Skill | null; diagnostics: Diagnostic[] } {
  const diagnostics: Diagnostic[] = [];
  const isDeclaredSkill = basename(filePath) === "SKILL.md";
  let rawContent: string;
  try {
    rawContent = readFileSync(filePath, "utf-8");
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "failed to read skill file";
    return { skill: null, diagnostics: [{ message, path: filePath }] };
  }
  let frontmatter: Record<string, unknown>;
  try {
    ({ frontmatter } = parseFrontmatter(rawContent));
  } catch (error) {
    if (isDeclaredSkill) {
      const message =
        error instanceof Error ? error.message : "failed to parse skill file";
      diagnostics.push({ message, path: filePath });
    }
    return { skill: null, diagnostics };
  }
  const description = frontmatter.description;
  const hasDescription =
    typeof description === "string" && description.trim() !== "";
  if (!isDeclaredSkill && !hasDescription) return { skill: null, diagnostics };

  const skillDir = dirname(filePath);
  for (const message of validateDescription(description))
    diagnostics.push({ message, path: filePath });
  // Name from frontmatter, or the parent directory's name
  const name =
    (typeof frontmatter.name === "string" ? frontmatter.name : undefined) ||
    basename(skillDir);
  for (const message of validateName(name))
    diagnostics.push({ message, path: filePath });
  // Still load the skill with warnings, unless the description is missing or empty.
  if (!hasDescription) return { skill: null, diagnostics };
  return {
    skill: {
      name,
      description,
      filePath,
      baseDir: skillDir,
      scope,
      disableModelInvocation: frontmatter["disable-model-invocation"] === true,
    },
    diagnostics,
  };
}

/**
 * The skill files below `dir`. A directory with a `SKILL.md` is a skill root and is not searched further; otherwise
 * `.md` files count per `layout`, and subdirectories are searched (skipping dot folders, `node_modules`, and what
 * `.gitignore`/`.ignore`/`.fdignore` exclude).
 */
function collectSkillEntries(
  dir: string,
  layout: SkillLayout,
  track: Track,
  ig: IgnoreMatcher = ignore(),
  root: string = dir,
): string[] {
  const entries: string[] = [];
  track(dir);
  if (!existsSync(dir)) return entries;
  addIgnoreRules(ig, dir, root, track);
  try {
    const dirEntries = readdirSync(dir, { withFileTypes: true });
    for (const entry of dirEntries) {
      if (entry.name !== "SKILL.md") continue;
      const fullPath = join(dir, entry.name);
      let isFile = entry.isFile();
      if (entry.isSymbolicLink()) {
        try {
          isFile = statSync(fullPath).isFile();
        } catch {
          continue;
        }
      }
      if (isFile && !ig.ignores(toPosixPath(relative(root, fullPath)))) {
        entries.push(fullPath);
        return entries;
      }
    }
    for (const entry of dirEntries) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      const fullPath = join(dir, entry.name);
      let isDir = entry.isDirectory();
      let isFile = entry.isFile();
      if (entry.isSymbolicLink()) {
        try {
          const stats = statSync(fullPath);
          isDir = stats.isDirectory();
          isFile = stats.isFile();
        } catch {
          continue; // Broken symlink
        }
      }
      const relPath = toPosixPath(relative(root, fullPath));
      if (
        isFile &&
        entry.name.endsWith(".md") &&
        !ig.ignores(relPath) &&
        (layout === "pi" ? dir === root : dir !== root)
      ) {
        entries.push(fullPath);
        continue;
      }
      if (!isDir || ig.ignores(`${relPath}/`)) continue;
      entries.push(...collectSkillEntries(fullPath, layout, track, ig, root));
    }
  } catch {
    // Unreadable directory: no skills from it.
  }
  return entries;
}

/** Load every skill below `dir`. */
export function loadSkillsFromDir(
  dir: string,
  scope: SkillScope,
  layout: SkillLayout,
  track: Track = () => {},
): { skills: Skill[]; diagnostics: Diagnostic[] } {
  const skills: Skill[] = [];
  const diagnostics: Diagnostic[] = [];
  for (const file of collectSkillEntries(dir, layout, track)) {
    track(file);
    const result = loadSkillFromFile(file, scope);
    if (result.skill) skills.push(result.skill);
    diagnostics.push(...result.diagnostics);
  }
  return { skills, diagnostics };
}

/**
 * The first skill of each name wins and the others are reported; the same file reached twice (through a symlink) is
 * skipped silently. `realpath` maps a file to its identity.
 */
export function dedupeSkills(
  skills: readonly Skill[],
  realpath: (path: string) => string,
) {
  const byName = new Map<string, Skill>();
  const seenFiles = new Set<string>();
  const diagnostics: Diagnostic[] = [];
  for (const skill of skills) {
    const key = realpath(skill.filePath);
    if (seenFiles.has(key)) continue;
    const existing = byName.get(skill.name);
    if (existing) {
      diagnostics.push({
        message: `name "${skill.name}" collision; using ${existing.filePath}`,
        path: skill.filePath,
      });
      continue;
    }
    byName.set(skill.name, skill);
    seenFiles.add(key);
  }
  return { skills: [...byName.values()], diagnostics };
}

function escapeXml(str: string) {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * The skills for a system prompt, in the Agent Skills XML format. Skills with `disable-model-invocation` are left
 * out (only `/skill:name` reaches them). `fileReadTool` names the tool that loads skill files.
 */
export function formatSkillsForPrompt(
  skills: readonly Skill[],
  fileReadTool: "read" | "bash" | "indirect" = "read",
): string {
  const visibleSkills = skills.filter((s) => !s.disableModelInvocation);
  if (visibleSkills.length === 0) return "";
  const lines = [
    "The following skills provide specialized instructions for specific tasks.",
    fileReadTool === "read"
      ? "Use the read tool to load a skill's file when the task matches its description."
      : fileReadTool === "bash"
        ? "Use bash to load a skill's file when the task matches its description."
        : "Load a skill's file when the task matches its description.",
    "Resolve relative paths against the skill's directory (parent of SKILL.md). Use absolute paths in tool calls.",
    "",
    "<available_skills>",
  ];
  for (const skill of visibleSkills) {
    lines.push(
      "  <skill>",
      `    <name>${escapeXml(skill.name)}</name>`,
      `    <description>${escapeXml(skill.description)}</description>`,
      `    <location>${escapeXml(skill.filePath)}</location>`,
      "  </skill>",
    );
  }
  lines.push("</available_skills>");
  return lines.join("\n");
}

/**
 * `/skill:name args` as pi's `<skill>` block followed by the arguments; `undefined` when the text is not a skill
 * command or names no skill. Reads the skill file now, so edits apply at once.
 */
export function expandSkillCommand(
  text: string,
  skills: readonly Skill[],
): string | undefined {
  if (!text.startsWith("/skill:")) return undefined;
  const spaceIndex = text.search(/\s/);
  const skillName =
    spaceIndex === -1 ? text.slice(7) : text.slice(7, spaceIndex);
  const args = spaceIndex === -1 ? "" : text.slice(spaceIndex + 1).trim();
  const skill = skills.find((s) => s.name === skillName);
  if (!skill) return undefined;
  const body = stripFrontmatter(readFileSync(skill.filePath, "utf-8")).trim();
  const block = `<skill name="${skill.name}" location="${skill.filePath}">\nReferences are relative to ${skill.baseDir}.\n\n${body}\n</skill>`;
  return args ? `${block}\n\n${args}` : block;
}
