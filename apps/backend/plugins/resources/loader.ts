import { statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { ResourceSummary } from "./contract.ts";
import { displayPath } from "@alex/app/v1/node";
import {
  canonicalizePath,
  findGitPaths,
  loadContextFiles,
  type ContextFile,
} from "./context-files.js";
import {
  dedupeTemplates,
  expandPromptTemplate,
  loadTemplatesFromDir,
  type PromptTemplate,
} from "./prompt-templates.js";
import {
  dedupeSkills,
  expandSkillCommand,
  loadSkillsFromDir,
  type Skill,
} from "./skills.js";
import type { Diagnostic } from "./types.js";

/** How often a cached load checks its files again. */
const CHECK_INTERVAL_MS = 2000;
/** Cached cwds at once; the least recently used is dropped first. */
const MAX_CACHED = 64;

export type LoadedResources = {
  contextFiles: ContextFile[];
  skills: Skill[];
  templates: PromptTemplate[];
  diagnostics: Diagnostic[];
};
type Entry = {
  value: LoadedResources;
  /** Every path the load looked at, with what it saw. */
  fingerprint: Map<string, string>;
  checkedAt: number;
};

function signature(path: string) {
  try {
    const info = statSync(path);
    return `${info.mtimeMs}:${info.size}:${info.ino}`;
  } catch {
    return "-";
  }
}

/** `.agents/skills` in `cwd` and each ancestor, up to the git root (or the filesystem root outside a repo). */
function projectSkillDirs(cwd: string) {
  const gitRoot = findGitPaths(cwd)?.repoDir;
  const dirs: string[] = [];
  let dir = cwd;
  while (true) {
    dirs.push(join(dir, ".agents", "skills"));
    if (gitRoot && dir === gitRoot) break;
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return dirs;
}

/**
 * Context files, skills, and prompt templates for a cwd (`null`: global only, for scratch conversations). Loads are
 * cached per cwd and reused while none of the files and folders they looked at changed; that is checked at most every
 * 2 s, so edits apply from the next request and unchanged files give identical prompt text.
 */
export function createResourceLoader(options: {
  /** `ALEX_HOME`: its `AGENTS.md`, `skills/`, and `prompts/` are global. */
  alexHome: string;
  /** The user's home folder, for `~/.agents/skills` and display paths. */
  userHome?: string;
  checkIntervalMs?: number;
}) {
  const alexHome = resolve(options.alexHome);
  const userHome = resolve(options.userHome ?? homedir());
  const checkIntervalMs = options.checkIntervalMs ?? CHECK_INTERVAL_MS;
  const cache = new Map<string, Entry>();

  function loadNow(cwd: string | null): Entry {
    const fingerprint = new Map<string, string>();
    const track = (path: string) => {
      if (!fingerprint.has(path)) fingerprint.set(path, signature(path));
    };
    const diagnostics: Diagnostic[] = [];
    const contextFiles = loadContextFiles({ globalDir: alexHome, cwd, track });

    // Project skills first: on a name collision the closest definition wins, as in pi.
    const userAgentsSkills = join(userHome, ".agents", "skills");
    const skillSources = [
      ...(cwd === null
        ? []
        : projectSkillDirs(cwd)
            .filter((dir) => dir !== userAgentsSkills)
            .map((dir) => ({
              dir,
              scope: "project" as const,
              layout: "agents" as const,
            }))),
      {
        dir: join(alexHome, "skills"),
        scope: "global" as const,
        layout: "pi" as const,
      },
      {
        dir: userAgentsSkills,
        scope: "global" as const,
        layout: "agents" as const,
      },
    ];
    const allSkills: Skill[] = [];
    for (const source of skillSources) {
      const result = loadSkillsFromDir(
        source.dir,
        source.scope,
        source.layout,
        track,
      );
      allSkills.push(...result.skills);
      diagnostics.push(...result.diagnostics);
    }
    const skills = dedupeSkills(allSkills, canonicalizePath);
    diagnostics.push(...skills.diagnostics);

    const allTemplates: PromptTemplate[] = [];
    const templateSources = [
      ...(cwd === null
        ? []
        : [
            { dir: join(cwd, ".agents", "prompts"), scope: "project" as const },
          ]),
      { dir: join(alexHome, "prompts"), scope: "global" as const },
    ];
    for (const source of templateSources) {
      const result = loadTemplatesFromDir(source.dir, source.scope, track);
      allTemplates.push(...result.templates);
      diagnostics.push(...result.diagnostics);
    }
    const templates = dedupeTemplates(allTemplates);
    diagnostics.push(...templates.diagnostics);
    return {
      value: {
        contextFiles,
        skills: skills.skills,
        templates: templates.templates,
        diagnostics,
      },
      fingerprint,
      checkedAt: Date.now(),
    };
  }

  function unchanged(entry: Entry) {
    for (const [path, seen] of entry.fingerprint)
      if (signature(path) !== seen) return false;
    return true;
  }

  function load(cwd: string | null): LoadedResources {
    const key = cwd === null ? "" : resolve(cwd);
    const cached = cache.get(key);
    let entry: Entry;
    if (cached && Date.now() - cached.checkedAt < checkIntervalMs)
      entry = cached;
    else if (cached && unchanged(cached)) {
      cached.checkedAt = Date.now();
      entry = cached;
    } else entry = loadNow(key === "" ? null : key);
    cache.delete(key);
    cache.set(key, entry);
    for (const old of cache.keys()) {
      if (cache.size <= MAX_CACHED) break;
      cache.delete(old);
    }
    return entry.value;
  }

  return {
    load,
    /** The wire summary of `load(cwd)`. */
    describe(cwd: string | null): ResourceSummary {
      const value = load(cwd);
      return {
        contextFiles: value.contextFiles.map((file) => ({
          path: file.path,
          displayPath: displayPath(file.path, userHome),
          scope: file.scope,
          bytes: Buffer.byteLength(file.content),
        })),
        skills: value.skills.map((skill) => ({
          name: skill.name,
          description: skill.description,
          path: skill.filePath,
          scope: skill.scope,
          modelInvocable: !skill.disableModelInvocation,
        })),
        templates: value.templates.map((template) => ({
          name: template.name,
          description: template.description,
          ...(template.argumentHint
            ? { argumentHint: template.argumentHint }
            : {}),
          scope: template.scope,
        })),
        diagnostics: value.diagnostics,
      };
    },
    /** `/skill:name args` or `/template args`, expanded; `undefined` for anything else (sent as typed). */
    expand(cwd: string | null, text: string): string | undefined {
      const value = load(cwd);
      return text.startsWith("/skill:")
        ? expandSkillCommand(text, value.skills)
        : expandPromptTemplate(text, value.templates);
    },
  };
}
export type ResourceLoader = ReturnType<typeof createResourceLoader>;
