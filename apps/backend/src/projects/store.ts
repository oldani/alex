import { randomUUID } from "node:crypto";
import { realpath, stat } from "node:fs/promises";
import { basename } from "node:path";
import type { SqliteDatabase } from "@earendil-works/chord/sqlite";
import type { Project } from "@alex/protocol";
import { displayPath, expandPath, fileError } from "../fs/directories.js";
import { HttpError } from "../http/errors.js";
import type { Git } from "./git.js";

type Row = {
  id: string;
  name: string;
  path: string;
  kind: Project["kind"];
  git_root: string | null;
  last_used_at: number | null;
};
export function createProjects(db: SqliteDatabase, git: Git) {
  const listeners = new Set<(projects: Project[]) => void>();
  const missingCache = new Map<
    string,
    { until: number; value: Promise<boolean> }
  >();
  let revision = 0;
  function missing(path: string) {
    const cached = missingCache.get(path);
    if (cached && cached.until > Date.now()) return cached.value;
    const value = new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => resolve(true), 1000);
      void stat(path)
        .then(
          (info) => resolve(!info.isDirectory()),
          () => resolve(true),
        )
        .finally(() => clearTimeout(timer));
    });
    missingCache.set(path, { until: Date.now() + 10_000, value });
    return value;
  }
  async function project(row: Row): Promise<Project> {
    return {
      id: row.id,
      name: row.name,
      path: row.path,
      displayPath: displayPath(row.path),
      kind: row.kind,
      missing: await missing(row.path),
      lastUsedAt: row.last_used_at,
    };
  }
  async function row(id: string) {
    const found = await db.get<Row>("SELECT * FROM projects WHERE id = ?", id);
    if (!found)
      throw new HttpError(404, "project_not_found", "Project not found");
    return found;
  }
  async function list(): Promise<Project[]> {
    const version = revision;
    const rows = await db.all<Row>(
      "SELECT * FROM projects ORDER BY last_used_at DESC, name COLLATE NOCASE, id",
    );
    const result = await Promise.all(rows.map(project));
    return version === revision ? result : list();
  }
  async function publish() {
    revision++;
    const projects = await list();
    for (const listener of listeners) listener(projects);
  }
  async function add(input: string, name?: string) {
    let path: string;
    try {
      path = await realpath(expandPath(input));
      if (!(await stat(path)).isDirectory())
        throw new HttpError(422, "not_a_folder", "Choose a folder");
    } catch (error) {
      if (
        error instanceof Error &&
        "code" in error &&
        (error.code === "ENOENT" || error.code === "ENOTDIR")
      )
        throw new HttpError(422, "not_a_folder", "Choose an existing folder");
      return fileError(error);
    }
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
        throw new HttpError(
          409,
          "project_exists",
          "Already added",
          existing.id,
        );
      throw error;
    }
    await publish();
    return project(await row(id));
  }
  async function rename(id: string, name: string) {
    await row(id);
    await db.run("UPDATE projects SET name = ? WHERE id = ?", name, id);
    await publish();
    return project(await row(id));
  }
  async function remove(id: string) {
    const existing = await row(id);
    await db.run("DELETE FROM projects WHERE id = ?", id);
    missingCache.delete(existing.path);
    await publish();
  }
  async function touch(id: string) {
    await row(id);
    await db.run(
      "UPDATE projects SET last_used_at = ? WHERE id = ?",
      Date.now(),
      id,
    );
    await publish();
  }
  async function requireAvailable(id: string) {
    const found = await row(id);
    // Starts must not trust the display cache.
    if (
      !(await stat(found.path).then(
        (info) => info.isDirectory(),
        () => false,
      ))
    )
      throw new HttpError(409, "project_missing", "Project folder not found");
    return found;
  }
  async function detect(id: string) {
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
    if (!root) throw new HttpError(404, "not_git", "Not a git project");
    return found.path;
  }
  return {
    add,
    list,
    rename,
    remove,
    touch,
    requireAvailable,
    status: async (id: string) => git.status(await detect(id)),
    branches: async (id: string) => git.branches(await detect(id)),
    subscribe(listener: (projects: Project[]) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
export type Projects = ReturnType<typeof createProjects>;
