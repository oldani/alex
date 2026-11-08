import { existsSync, readFileSync, statSync } from "node:fs";
import { opendir, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import ignore from "ignore";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { FileSearchResult, FileSuggestion } from "@alex/protocol";
import type { ExecutionEnv } from "../agent/execution-env.js";

const MAX_ENTRIES = 50_000;
const EXCLUDE = ["node_modules", ".git"];
const TTL_MS = 10_000;
/** Listings kept at once, newest used last. */
const MAX_CACHED = 16;
/** The fallback walk stops after this long, like `listFiles`'s own timeout. */
const WALK_TIMEOUT_MS = 10_000;

type Listing = { entries: FileSuggestion[]; truncated: boolean };
type Cached = { listing: Promise<Listing>; at: number; refreshing: boolean };

/**
 * Lists folders for `@` references and matches queries on the server. Each listing is cached for 10 s; a stale
 * one is answered at once and refreshed in the background. Queries follow pi's editor: a query with a `/` searches
 * below the folder it names, relative to the cwd (`src/`, `../`), the home folder (`~/`), or the root (`/`).
 */
export function createFileSearch(options: {
  createEnv: (cwd: string) => ExecutionEnv;
  ttlMs?: number;
  home?: string;
}) {
  const ttlMs = options.ttlMs ?? TTL_MS;
  const home = options.home ?? homedir();
  const cache = new Map<string, Cached>();

  async function load(dir: string): Promise<Listing> {
    const env = options.createEnv(dir);
    const result = await env.listFiles?.(
      ".",
      { exclude: EXCLUDE, maxEntries: MAX_ENTRIES },
      BACKGROUND_CONTEXT,
    );
    if (result?.ok) {
      const entries: FileSuggestion[] = [];
      for (const entry of result.value.entries) {
        if (entry.kind !== "symlink") {
          entries.push({ path: entry.path, kind: entry.kind });
          continue;
        }
        // Links are listed, not followed; one to a folder is offered as a folder.
        let kind: FileSuggestion["kind"] = "file";
        try {
          if (statSync(join(dir, entry.path)).isDirectory()) kind = "directory";
        } catch {
          // A broken link reads as a file.
        }
        entries.push({ path: entry.path, kind });
      }
      return { entries, truncated: result.value.truncated };
    }
    if (result && result.error.code !== "not_supported") throw result.error;
    return walk(dir);
  }

  function listing(dir: string): Promise<Listing> {
    const now = Date.now();
    const cached = cache.get(dir);
    if (cached) {
      cache.delete(dir);
      cache.set(dir, cached);
      if (now - cached.at >= ttlMs && !cached.refreshing) {
        cached.refreshing = true;
        load(dir).then(
          (fresh) => {
            if (cache.get(dir) === cached)
              cache.set(dir, {
                listing: Promise.resolve(fresh),
                at: Date.now(),
                refreshing: false,
              });
          },
          () => {
            cached.refreshing = false;
          },
        );
      }
      return cached.listing;
    }
    const entry: Cached = { listing: load(dir), at: now, refreshing: false };
    entry.listing.catch(() => {
      if (cache.get(dir) === entry) cache.delete(dir);
    });
    cache.set(dir, entry);
    for (const key of cache.keys()) {
      if (cache.size <= MAX_CACHED) break;
      cache.delete(key);
    }
    return entry.listing;
  }

  return {
    async search(
      cwd: string,
      query: string,
      limit = 20,
    ): Promise<FileSearchResult> {
      const scope = await scoped(cwd, query, home);
      let { entries, truncated } = await listing(scope.listDir);
      if (scope.within) {
        const prefix = `${scope.within}/`;
        entries = entries
          .filter((entry) => entry.path.startsWith(prefix))
          .map((entry) => ({
            ...entry,
            path: entry.path.slice(prefix.length),
          }));
      }
      const matches = rankFiles(entries, scope.query);
      return {
        items: matches.slice(0, limit).map((entry) => ({
          kind: entry.kind,
          path: `${scope.displayBase}${entry.path}${entry.kind === "directory" ? "/" : ""}`,
        })),
        truncated: truncated || matches.length > limit,
      };
    },
  };
}
export type FileSearch = ReturnType<typeof createFileSearch>;

/**
 * Where a query searches: the folder to list, a sub-path of that listing (`within`), the text to match, and what to
 * put before each result so it reads like what was typed.
 */
async function scoped(cwd: string, query: string, home: string) {
  const unscoped = { listDir: cwd, within: "", query, displayBase: "" };
  const slash = query.lastIndexOf("/");
  if (slash === -1) return unscoped;
  const displayBase = query.slice(0, slash + 1);
  const base = displayBase.startsWith("~/")
    ? join(home, displayBase.slice(2))
    : isAbsolute(displayBase)
      ? displayBase
      : resolve(cwd, displayBase);
  try {
    if (!(await stat(base)).isDirectory()) return unscoped;
  } catch {
    // Not a folder yet: match the whole query against paths below the cwd.
    return unscoped;
  }
  const rest = query.slice(slash + 1);
  const rel = relative(cwd, base);
  const inside =
    rel === "" ||
    (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
  // Below the cwd, the cwd's listing (and its cache) answers.
  return inside
    ? {
        listDir: cwd,
        within: rel.split(sep).join("/"),
        query: rest,
        displayBase,
      }
    : { listDir: resolve(base), within: "", query: rest, displayBase };
}

/** Whether `query`'s characters appear in `text` in order. */
function subsequence(text: string, query: string) {
  let at = 0;
  for (const char of query) {
    at = text.indexOf(char, at);
    if (at === -1) return false;
    at++;
  }
  return true;
}

function score(path: string, kind: FileSuggestion["kind"], query: string) {
  const lower = path.toLowerCase();
  const segments = lower.split("/");
  const name = segments.at(-1) ?? lower;
  const stem = name.replace(/\.[^.]*$/, "");
  let value = 0;
  if (!query) value = 1;
  else if (name === query) value = 100;
  else if (stem === query) value = 90;
  else if (name.startsWith(query)) value = 80;
  else if (name.includes(query)) value = 60;
  else if (segments.some((segment) => segment.startsWith(query))) value = 45;
  else if (lower.includes(query)) value = 30;
  else if (subsequence(name, query)) value = 20;
  else if (subsequence(lower, query)) value = 10;
  // Folders first among equals, as pi's editor does.
  return value > 0 && kind === "directory" ? value + 5 : value;
}

/** Matches ranked by basename, then path segments, then shallower and shorter paths. */
export function rankFiles(entries: readonly FileSuggestion[], query: string) {
  const needle = query.toLowerCase();
  const scored: { entry: FileSuggestion; score: number; depth: number }[] = [];
  for (const entry of entries) {
    const value = score(entry.path, entry.kind, needle);
    if (value > 0)
      scored.push({ entry, score: value, depth: entry.path.split("/").length });
  }
  scored.sort(
    (a, b) =>
      b.score - a.score ||
      a.depth - b.depth ||
      a.entry.path.length - b.entry.path.length ||
      (a.entry.path < b.entry.path ? -1 : a.entry.path > b.entry.path ? 1 : 0),
  );
  return scored.map((item) => item.entry);
}

/**
 * A bounded walk for environments without `listFiles`: breadth first, skipping `node_modules` and `.git`, and what
 * the `.gitignore` files met on the way exclude.
 */
async function walk(root: string): Promise<Listing> {
  const deadline = Date.now() + WALK_TIMEOUT_MS;
  const entries: FileSuggestion[] = [];
  const ig = ignore();
  const queue = [""];
  while (queue.length > 0) {
    const dir = queue.shift() as string;
    const gitignore = join(root, dir, ".gitignore");
    if (existsSync(gitignore)) {
      try {
        const prefix = dir ? `${dir}/` : "";
        ig.add(
          readFileSync(gitignore, "utf8")
            .split(/\r?\n/)
            .filter((line) => line.trim() && !line.startsWith("#"))
            .map((line) => {
              const negated = line.startsWith("!");
              const pattern = (negated ? line.slice(1) : line).replace(
                /^\//,
                "",
              );
              return `${negated ? "!" : ""}${prefix}${pattern}`;
            }),
        );
      } catch {
        // Unreadable: no rules from it.
      }
    }
    let handle: Awaited<ReturnType<typeof opendir>>;
    try {
      handle = await opendir(join(root, dir));
    } catch {
      continue;
    }
    const children: { name: string; directory: boolean }[] = [];
    for await (const dirent of handle)
      children.push({ name: dirent.name, directory: dirent.isDirectory() });
    children.sort((a, b) => (a.name < b.name ? -1 : 1));
    for (const child of children) {
      if (EXCLUDE.includes(child.name)) continue;
      const path = dir ? `${dir}/${child.name}` : child.name;
      if (ig.ignores(child.directory ? `${path}/` : path)) continue;
      entries.push({ path, kind: child.directory ? "directory" : "file" });
      if (entries.length >= MAX_ENTRIES || Date.now() > deadline)
        return { entries, truncated: true };
      if (child.directory) queue.push(path);
    }
  }
  return { entries, truncated: false };
}
