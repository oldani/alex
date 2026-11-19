/**
 * Ported from pi (https://github.com/earendil-works/pi), packages/coding-agent/src/core/resource-loader.ts
 * (`loadContextFileFromDir`, `findShadowedContextFile`, `loadProjectContextFiles`) and `findGitPaths` in
 * core/footer-data-provider.ts. MIT License, Copyright (c) 2025 Mario Zechner.
 *
 * Unlike pi, files are deduplicated by realpath, so a symlinked copy loads once.
 */
import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import {
  basename,
  dirname,
  join,
  relative,
  resolve,
  sep,
  isAbsolute,
} from "node:path";
import { stripBom } from "./frontmatter.js";
import type { Track } from "./types.js";

const CONTEXT_FILE_NAMES = [
  "AGENTS.override.md",
  "AGENTS.md",
  "AGENTS.MD",
  "CLAUDE.md",
  "CLAUDE.MD",
];
export type ContextFile = {
  path: string;
  content: string;
  scope: "global" | "project";
};

export function canonicalizePath(path: string) {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
}
/** True when `child` is `parent` or inside it. */
function isPathWithin(parent: string, child: string) {
  const rel = relative(resolve(parent), resolve(child));
  return (
    rel === "" ||
    (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
  );
}
const pathsEqual = (left: string, right: string) =>
  resolve(left) === resolve(right);

/** The first context file candidate in `dir`, in precedence order. */
function loadContextFileFromDir(
  dir: string,
  track: Track = () => {},
): { path: string; content: string } | null {
  track(dir);
  for (const filename of CONTEXT_FILE_NAMES) {
    const filePath = join(dir, filename);
    if (!existsSync(filePath)) continue;
    try {
      if (!statSync(filePath).isFile()) continue;
      track(filePath);
      return {
        path: filePath,
        content: stripBom(readFileSync(filePath, "utf-8")),
      };
    } catch {
      // Unreadable: try the next candidate.
    }
  }
  return null;
}

type GitPaths = { repoDir: string; commonGitDir: string };
/** The nearest git work tree at or above `cwd`, following a worktree's `.git` file. */
export function findGitPaths(cwd: string): GitPaths | null {
  let dir = cwd;
  while (true) {
    const gitPath = join(dir, ".git");
    if (existsSync(gitPath)) {
      try {
        const stat = statSync(gitPath);
        if (stat.isFile()) {
          const content = readFileSync(gitPath, "utf8").trim();
          if (content.startsWith("gitdir: ")) {
            const gitDir = resolve(dir, content.slice(8).trim());
            if (!existsSync(join(gitDir, "HEAD"))) return null;
            const commonDirPath = join(gitDir, "commondir");
            const commonGitDir = existsSync(commonDirPath)
              ? resolve(gitDir, readFileSync(commonDirPath, "utf8").trim())
              : gitDir;
            return { repoDir: dir, commonGitDir };
          }
        } else if (stat.isDirectory()) {
          if (!existsSync(join(gitPath, "HEAD"))) return null;
          return { repoDir: dir, commonGitDir: gitPath };
        }
      } catch {
        return null;
      }
    }
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/**
 * The main repo's context file that a nested linked worktree's own copy shadows: both occupy the same logical
 * repository scope, so loading both applies that context twice. Returned canonicalized.
 */
function findShadowedContextFile(cwd: string): string | undefined {
  const gitPaths = findGitPaths(cwd);
  if (!gitPaths) return undefined;
  const commonGitDir = canonicalizePath(gitPaths.commonGitDir);
  const worktreeRoot = canonicalizePath(gitPaths.repoDir);
  const mainRepoRoot = dirname(commonGitDir);
  // False for an ordinary repo and for a sibling worktree, whose main repo is not an ancestor.
  if (
    !isPathWithin(mainRepoRoot, worktreeRoot) ||
    pathsEqual(worktreeRoot, mainRepoRoot)
  )
    return undefined;
  // A bare layout (`proj/.bare` + `proj/main`) or a submodule has no checked-out main worktree there.
  if (!pathsEqual(canonicalizePath(join(mainRepoRoot, ".git")), commonGitDir))
    return undefined;
  const worktreeContextFile = loadContextFileFromDir(worktreeRoot);
  return worktreeContextFile
    ? join(mainRepoRoot, basename(worktreeContextFile.path))
    : undefined;
}

/**
 * Where a linked worktree outside its main repository continues above its own root: the main repository's parent,
 * so the context files above the repository still apply (a worktree under `<ALEX_HOME>/worktrees` would lose them).
 */
function outsideWorktree(cwd: string) {
  const gitPaths = findGitPaths(cwd);
  if (!gitPaths) return undefined;
  const commonGitDir = canonicalizePath(gitPaths.commonGitDir);
  const worktreeRoot = canonicalizePath(gitPaths.repoDir);
  const mainRepoRoot = dirname(commonGitDir);
  if (isPathWithin(mainRepoRoot, worktreeRoot)) return undefined;
  // A bare layout or a submodule has no checked-out main worktree there.
  if (!pathsEqual(canonicalizePath(join(mainRepoRoot, ".git")), commonGitDir))
    return undefined;
  return { root: gitPaths.repoDir, continueAt: dirname(mainRepoRoot) };
}

/**
 * The global context file in `globalDir`, then, unless `cwd` is null, one per directory from the filesystem root
 * down to `cwd` (outermost first), each file once by realpath. Above a linked worktree outside its main repository,
 * the directories are the main repository's ancestors.
 */
export function loadContextFiles(options: {
  globalDir: string;
  cwd: string | null;
  track?: Track;
}): ContextFile[] {
  const track = options.track ?? (() => {});
  const files: ContextFile[] = [];
  const seen = new Set<string>();
  const global = loadContextFileFromDir(resolve(options.globalDir), track);
  if (global) {
    files.push({ ...global, scope: "global" });
    seen.add(canonicalizePath(global.path));
  }
  if (options.cwd === null) return files;
  const ancestors: ContextFile[] = [];
  let currentDir = resolve(options.cwd);
  const shadowed = findShadowedContextFile(currentDir);
  const outside = outsideWorktree(currentDir);
  while (true) {
    const file = loadContextFileFromDir(currentDir, track);
    // Compare the directory's real path, not the file's: a worktree AGENTS.md that symlinks to the main repo's
    // file resolves to the shadowed path itself.
    const isShadowed =
      shadowed !== undefined &&
      file !== null &&
      pathsEqual(
        join(canonicalizePath(currentDir), basename(file.path)),
        shadowed,
      );
    if (file && !isShadowed) {
      const key = canonicalizePath(file.path);
      if (!seen.has(key)) {
        ancestors.unshift({ ...file, scope: "project" });
        seen.add(key);
      }
    }
    const parentDir =
      outside && pathsEqual(currentDir, outside.root)
        ? outside.continueAt
        : dirname(currentDir);
    if (parentDir === currentDir) break;
    currentDir = parentDir;
  }
  files.push(...ancestors);
  return files;
}

/** pi's `renderProjectContext`. */
export function renderProjectContext(
  files: readonly { path: string; content: string }[],
) {
  return [
    "Project-specific instructions and guidelines:",
    ...files.map(
      ({ path, content }) =>
        `<project_instructions path="${path}">\n${content}\n</project_instructions>`,
    ),
  ].join("\n\n");
}
