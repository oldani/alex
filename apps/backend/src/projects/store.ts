import { randomUUID } from "node:crypto";
import { realpath, stat } from "node:fs/promises";
import { basename } from "node:path";
import type { SqliteDatabase } from "@earendil-works/chord/sqlite";
import type { Project } from "@alex/protocol";
import {
  canonicalHome,
  displayPath,
  errno,
  expandPath,
  fileError,
} from "../fs/directories.js";
import { ProjectError } from "./errors.js";
import type { Git } from "./git.js";

type Row = {
  id: string;
  name: string;
  path: string;
  kind: Project["kind"];
  git_root: string | null;
  last_used_at: number | null;
};
type Listener = (projects: Project[]) => void;

const TIMING = { missingTtlMs: 10_000, statTimeoutMs: 1000 };

const isFolder = (path: string) =>
  stat(path).then(
    (info) => info.isDirectory(),
    () => false,
  );

export function createProjects(
  db: SqliteDatabase,
  git: Git,
  warn: (error: unknown) => void,
  /** Overridable for tests. */
  { missingTtlMs, statTimeoutMs } = TIMING,
) {
  const listeners = new Set<Listener>();
  /** Listeners still owed their first snapshot. */
  const fresh = new Set<Listener>();
  /** The last answer of a stat that finished, used when a slow disk times out. */
  const known = new Map<string, boolean>();
  const checks = new Map<string, { until: number; value: Promise<boolean> }>();
  let changed = false;
  let draining: Promise<void> | undefined;
  let last = "";

  function missing(path: string) {
    const cached = checks.get(path);
    if (cached && cached.until > Date.now()) return cached.value;
    const settled = isFolder(path).then((folder) => {
      known.set(path, !folder);
      return !folder;
    });
    // A timeout is "unknown", not "missing": keep the last answer.
    const timeout = new Promise<boolean>((resolve) =>
      setTimeout(
        () => resolve(known.get(path) ?? false),
        statTimeoutMs,
      ).unref(),
    );
    const value = Promise.race([settled, timeout]);
    checks.set(path, { until: Date.now() + missingTtlMs, value });
    return value;
  }
  async function project(row: Row, home: string): Promise<Project> {
    return {
      id: row.id,
      name: row.name,
      path: row.path,
      displayPath: displayPath(row.path, home),
      kind: row.kind,
      missing: await missing(row.path),
      lastUsedAt: row.last_used_at,
    };
  }
  async function row(id: string) {
    const found = await db.get<Row>("SELECT * FROM projects WHERE id = ?", id);
    if (!found) throw new ProjectError("not_found", "Project not found");
    return found;
  }
  async function list(): Promise<Project[]> {
    const home = await canonicalHome();
    const rows = await db.all<Row>(
      "SELECT * FROM projects ORDER BY last_used_at DESC, name COLLATE NOCASE, id",
    );
    return Promise.all(rows.map((row) => project(row, home)));
  }
  /** One snapshot at a time, so listeners never see an older list after a newer one. */
  function drain() {
    draining ??= (async () => {
      try {
        while (changed || fresh.size) {
          changed = false;
          const newcomers = new Set(fresh);
          fresh.clear();
          const projects = await list();
          const json = JSON.stringify(projects);
          // Everyone gets a list that differs from the last one sent; newcomers always get one.
          const same = json === last;
          last = json;
          for (const listener of listeners)
            if (!same || newcomers.has(listener)) listener(projects);
        }
      } catch (error) {
        warn(error); // The next change or poll publishes again.
      } finally {
        draining = undefined;
      }
    })();
    return draining;
  }
  function publish() {
    changed = true;
    return drain();
  }
  // Folders can disappear without a write; recheck while anyone is watching.
  const poll = setInterval(() => {
    if (listeners.size) void publish();
  }, missingTtlMs);
  poll.unref();

  async function add(input: string, name?: string) {
    let path: string;
    try {
      path = await realpath(expandPath(input, await canonicalHome()));
    } catch (error) {
      const code = errno(error);
      if (code === "ENOENT" || code === "ENOTDIR")
        throw new ProjectError("not_a_folder", "Choose an existing folder");
      return fileError(error);
    }
    if (!(await isFolder(path)))
      throw new ProjectError("not_a_folder", "Choose a folder");
    const gitRoot = await git.detect(path);
    const id = randomUUID();
    try {
      await db.run(
        "INSERT INTO projects (id, name, path, kind, git_root, created_at) VALUES (?, ?, ?, ?, ?, ?)",
        id,
        name ?? (basename(path) || path),
        path,
        gitRoot ? "git" : "folder",
        gitRoot,
        Date.now(),
      );
    } catch (error) {
      const existing = await db.get<{ id: string }>(
        "SELECT id FROM projects WHERE path = ?",
        path,
      );
      if (existing)
        throw new ProjectError("exists", "Already added", existing.id);
      throw error;
    }
    await publish();
    return project(await row(id), await canonicalHome());
  }
  async function rename(id: string, name: string) {
    await row(id);
    await db.run("UPDATE projects SET name = ? WHERE id = ?", name, id);
    await publish();
    return project(await row(id), await canonicalHome());
  }
  async function remove(id: string) {
    const existing = await row(id);
    await db.run("DELETE FROM projects WHERE id = ?", id);
    checks.delete(existing.path);
    known.delete(existing.path);
    await publish();
  }
  /** Marks a project used when a conversation starts or gets a message; a removed project is ignored. */
  async function touch(id: string) {
    if (
      await db.runCounted(
        "UPDATE projects SET last_used_at = ? WHERE id = ?",
        Date.now(),
        id,
      )
    )
      await publish();
  }
  /** Starting a conversation checks the disk itself, never the display cache. */
  async function requireAvailable(id: string) {
    const found = await row(id);
    if (!(await isFolder(found.path)))
      throw new ProjectError("missing", "Project folder not found");
    return found;
  }
  /** Re-detects git on each git request, updating the row when a folder became a repo or stopped being one. */
  async function gitPath(id: string) {
    const found = await requireAvailable(id);
    const root = await git.detect(found.path);
    const kind = root ? "git" : "folder";
    if (found.kind !== kind || found.git_root !== root) {
      await db.run(
        "UPDATE projects SET kind = ?, git_root = ? WHERE id = ?",
        kind,
        root,
        id,
      );
      await publish();
    }
    if (!root) throw new ProjectError("not_git", "Not a git project");
    return found.path;
  }
  return {
    add,
    list,
    rename,
    remove,
    touch,
    requireAvailable,
    exists: async (id: string) =>
      !!(await db.get("SELECT 1 AS found FROM projects WHERE id = ?", id)),
    status: async (id: string) => git.status(await gitPath(id)),
    branches: async (id: string) => git.branches(await gitPath(id)),
    /** Delivers the current list, then every change, in order. */
    subscribe(listener: Listener) {
      listeners.add(listener);
      fresh.add(listener);
      void drain();
      return () => {
        listeners.delete(listener);
        fresh.delete(listener);
      };
    },
    close() {
      clearInterval(poll);
      listeners.clear();
      fresh.clear();
    },
  };
}
export type Projects = ReturnType<typeof createProjects>;
