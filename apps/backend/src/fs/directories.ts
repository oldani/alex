import { opendir, realpath, stat, lstat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import type { DirectoryEntry, DirectoryListing } from "@alex/protocol";
import { ProjectError } from "../projects/errors.js";

// Host-only filesystem access: canonicalization and following directory symlinks
// need Node stat (ExecutionEnv.fileInfo deliberately reports symlinks themselves).

export const MAX_DIRECTORY_ENTRIES = 2000;
/** Parallel stat calls per listing, so a huge folder can't exhaust file descriptors. */
const STAT_CONCURRENCY = 32;

let home: Promise<string> | undefined;
/** The realpath of the user's home folder; every `~` and `displayPath` uses it. */
export function canonicalHome() {
  home ??= realpath(homedir()).catch((error: unknown) => {
    home = undefined;
    throw error;
  });
  return home;
}

export function expandPath(path: string, home: string) {
  const expanded =
    path === "~"
      ? home
      : path.startsWith("~/")
        ? join(home, path.slice(2))
        : path;
  if (!isAbsolute(expanded))
    throw new ProjectError("bad_path", "Use an absolute folder path");
  return expanded;
}
export function displayPath(path: string, home: string) {
  const suffix = relative(home, path);
  return suffix === ""
    ? "~"
    : suffix !== ".." && !suffix.startsWith(`..${sep}`) && !isAbsolute(suffix)
      ? `~/${suffix}`
      : path;
}
/** The Node errno code of a filesystem failure, if it is one. */
export function errno(error: unknown) {
  return error instanceof Error &&
    "code" in error &&
    typeof error.code === "string" &&
    error.code.startsWith("E")
    ? error.code
    : undefined;
}
export function fileError(error: unknown): never {
  const code = errno(error);
  if (code === "EACCES" || code === "EPERM")
    throw new ProjectError("permission_denied", "Permission denied");
  if (code === "ENOENT" || code === "ENOTDIR")
    throw new ProjectError("folder_not_found", "Folder not found");
  throw error;
}
const exists = (path: string, follow: boolean) =>
  (follow ? stat(path) : lstat(path)).then(
    (info) => info,
    () => undefined,
  );
async function mapLimit<T, R>(items: T[], fn: (item: T) => Promise<R>) {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += STAT_CONCURRENCY)
    results.push(
      ...(await Promise.all(items.slice(i, i + STAT_CONCURRENCY).map(fn))),
    );
  return results;
}
const byName = (a: string, b: string) =>
  a.localeCompare(b, undefined, { sensitivity: "base" }) || a.localeCompare(b);

export async function listDirectories(
  input?: string,
): Promise<DirectoryListing> {
  try {
    const home = await canonicalHome();
    const path = await realpath(expandPath(input ?? home, home));
    const candidates: { name: string; link: boolean }[] = [];
    for await (const entry of await opendir(path))
      if (entry.isDirectory() || entry.isSymbolicLink())
        candidates.push({ name: entry.name, link: entry.isSymbolicLink() });
    const directories = (
      await mapLimit(candidates, async ({ name, link }) =>
        !link || (await exists(join(path, name), true))?.isDirectory()
          ? name
          : undefined,
      )
    )
      .filter((name) => name !== undefined)
      .sort(byName);
    // Sorted before the cap, so a truncated listing is the first names, not an arbitrary subset.
    const shown = directories.slice(0, MAX_DIRECTORY_ENTRIES);
    const entries = await mapLimit(
      shown,
      async (name): Promise<DirectoryEntry> => ({
        name,
        path: join(path, name),
        hidden: name.startsWith("."),
        isGitRoot: !!(await exists(join(path, name, ".git"), false)),
      }),
    );
    return {
      path,
      displayPath: displayPath(path, home),
      home,
      parent: dirname(path) === path ? null : dirname(path),
      entries,
      truncated: directories.length > shown.length,
    };
  } catch (error) {
    return fileError(error);
  }
}
