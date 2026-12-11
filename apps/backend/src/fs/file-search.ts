import { stat } from "node:fs/promises";
import { homedir } from "node:os";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  BACKGROUND_CONTEXT,
  withoutAbortSignal,
  type Context,
} from "@earendil-works/chord/context";
import type { FileSearch } from "@earendil-works/pi-durable/env";
import type { FileSearchResult } from "#src/app/v1/projects.ts";
import type { ExecutionEnv } from "#src/harness/execution-env.ts";
import { domainError } from "#src/app/v1/index.ts";

/** A search is opened again once it is this old, and at least `REOPEN_FACTOR` times as old as its walk took. */
const TTL_MS = 10_000;
const REOPEN_FACTOR = 5;
/** Searches kept open at once, newest used last. */
const MAX_OPEN = 16;

// Adapted from pi/apps/p2/plugins/file-index/worker.ts (MIT).
/**
 * Directories listed but searched only once the query names them (`@node_modules/`): dependencies, caches, trash and
 * macOS bundles, which hold most of a home folder's entries and are rarely what a mention means.
 */
const DEFER = [
  "node_modules",
  ".cache",
  "Caches",
  ".npm",
  ".pnpm-store",
  ".yarn",
  ".cargo",
  ".rustup",
  ".gradle",
  ".m2",
  ".venv",
  "__pycache__",
  ".Trash",
  "*.app",
  "*.bundle",
  "*.framework",
  "*.photoslibrary",
  "*.xcassets",
];

/** A search of one folder, and when it was opened; `walked` is how long its walk took, once a query saw it end. */
type Open = { search: Promise<FileSearch>; opened: number; walked?: number };
/** A folder's search, and the one replacing it: `current` answers until `next` has walked the whole folder. */
type Kept = { current: Open; next?: Open | undefined };

/**
 * `@` completion through the pi-env daemon's fuzzy search (`openFileSearch`): one search per folder, whose walk runs
 * in the daemon while each query ranks what it found so far. A search older than its TTL is replaced in the
 * background. Queries follow pi's editor: a query with a `/` searches below the folder it names, relative to the cwd
 * (`src/`, `../`), the home folder (`~/`), or the root (`/`).
 */
export function createFileSearch(options: {
  createEnv: (cwd: string) => ExecutionEnv;
  ttlMs?: number;
  home?: string;
}) {
  const ttlMs = options.ttlMs ?? TTL_MS;
  const home = options.home ?? homedir();
  const kept = new Map<string, Kept>();

  const close = (open: Open | undefined) =>
    void open?.search.then(
      (search) => search.close(BACKGROUND_CONTEXT),
      // A search that failed to open has nothing to close; its query reported the failure.
      () => undefined,
    );

  /** Opens a search of `dir`. It outlives the query that opened it. */
  function start(dir: string, ctx: Context): Open {
    const search = (async () => {
      const env = options.createEnv(dir);
      if (!env.openFileSearch)
        throw domainError(
          "file_search_unavailable",
          "File search needs the pi-env daemon",
        );
      const context = withoutAbortSignal(ctx);
      const root = await env.canonicalPath(dir, context);
      if (!root.ok) throw root.error;
      const opened = await env.openFileSearch(
        root.value,
        { defer: DEFER },
        context,
      );
      if (!opened.ok) throw opened.error;
      return opened.value;
    })();
    return { search, opened: Date.now() };
  }

  const due = (open: Open) =>
    open.walked !== undefined &&
    Date.now() - open.opened >= Math.max(ttlMs, REOPEN_FACTOR * open.walked);

  /** Asks `open`, noting when its walk ended; a failed search is dropped, so the next query opens it again. */
  async function ask(
    dir: string,
    open: Open,
    text: string,
    limit: number,
    ctx: Context,
  ) {
    try {
      const result = await (await open.search).query(text, { limit }, ctx);
      if (!result.ok) throw result.error;
      if (result.value.complete && open.walked === undefined)
        open.walked = Date.now() - open.opened;
      return result.value;
    } catch (error) {
      const entry = kept.get(dir);
      if (entry?.current === open || entry?.next === open) {
        kept.delete(dir);
        close(entry.current);
        close(entry.next);
      }
      throw error;
    }
  }

  async function query(dir: string, text: string, limit: number, ctx: Context) {
    let entry = kept.get(dir);
    kept.delete(dir);
    if (!entry) {
      entry = { current: start(dir, ctx) };
      for (const [key, old] of kept) {
        if (kept.size < MAX_OPEN) break;
        kept.delete(key);
        close(old.current);
        close(old.next);
      }
    }
    kept.set(dir, entry);
    if (!entry.next && due(entry.current)) entry.next = start(dir, ctx);
    const { next } = entry;
    if (next) {
      const fresh = await ask(dir, next, text, limit, ctx);
      if (fresh.complete && entry.next === next) {
        close(entry.current);
        entry.current = next;
        entry.next = undefined;
        return fresh;
      }
    }
    return ask(dir, entry.current, text, limit, ctx);
  }

  return {
    async search(
      cwd: string,
      text: string,
      ctx: Context,
      limit = 20,
    ): Promise<FileSearchResult> {
      const scope = await scoped(cwd, text, home);
      const found = await query(scope.dir, scope.query, limit, ctx);
      // The daemon's paths are relative to the searched folder: show them as typed.
      const shift = scope.display.length - scope.strip;
      return {
        items: found.matches.map((match) => ({
          kind: match.dir ? ("directory" as const) : ("file" as const),
          path: `${scope.display}${match.path.slice(scope.strip)}${match.dir ? "/" : ""}`,
          ...(match.marks?.length
            ? {
                marks: match.marks
                  .filter((mark) => mark >= scope.strip)
                  .map((mark) => mark + shift),
              }
            : {}),
        })),
        truncated: found.truncated,
        complete: found.complete,
      };
    },
    close() {
      for (const entry of kept.values()) {
        close(entry.current);
        close(entry.next);
      }
      kept.clear();
    },
  };
}

/**
 * What a query searches: the folder whose search answers it, the text to ask, and how to show each result as typed
 * (`display` replaces the first `strip` characters of the daemon's path). Below the cwd, the cwd's search answers.
 */
async function scoped(cwd: string, text: string, home: string) {
  const unscoped = { dir: cwd, query: text, display: "", strip: 0 };
  const slash = text.lastIndexOf("/");
  if (slash === -1) return unscoped;
  const display = text.slice(0, slash + 1);
  const base = display.startsWith("~/")
    ? join(home, display.slice(2))
    : isAbsolute(display)
      ? display
      : resolve(cwd, display);
  try {
    if (!(await stat(base)).isDirectory()) return unscoped;
  } catch {
    // Not a folder yet: the cwd's search matches the whole query.
    return unscoped;
  }
  const rest = text.slice(slash + 1);
  const rel = relative(cwd, base);
  const inside =
    rel === "" ||
    (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
  if (!inside) return { dir: resolve(base), query: rest, display, strip: 0 };
  const within = rel === "" ? "" : `${rel.split(sep).join("/")}/`;
  return { dir: cwd, query: `${within}${rest}`, display, strip: within.length };
}
