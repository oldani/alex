import { opendir, realpath, stat, lstat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, sep } from "node:path";
import type { DirectoryEntry, DirectoryListing } from "@alex/protocol";
import { HttpError } from "../http/errors.js";

// Host-only filesystem access: canonicalization and following directory symlinks
// need Node stat (ExecutionEnv.fileInfo deliberately reports symlinks themselves).
export function expandPath(path: string, home = homedir()) {
  const expanded =
    path === "~"
      ? home
      : path.startsWith("~/")
        ? join(home, path.slice(2))
        : path;
  if (!isAbsolute(expanded))
    throw new HttpError(400, "bad_request", "Use an absolute folder path");
  return expanded;
}
export function displayPath(path: string, home = homedir()) {
  const suffix = relative(home, path);
  return suffix === ""
    ? "~"
    : suffix !== ".." && !suffix.startsWith(`..${sep}`) && !isAbsolute(suffix)
      ? `~/${suffix}`
      : path;
}
export function fileError(error: unknown): never {
  if (error instanceof Error && "code" in error) {
    if (error.code === "EACCES" || error.code === "EPERM")
      throw new HttpError(403, "permission_denied", "Permission denied");
    if (error.code === "ENOENT" || error.code === "ENOTDIR")
      throw new HttpError(404, "not_found", "Folder not found");
  }
  throw error;
}
export async function listDirectories(
  input?: string,
): Promise<DirectoryListing> {
  try {
    const home = await realpath(homedir());
    const path = await realpath(expandPath(input ?? home, home));
    const entries: DirectoryEntry[] = [];
    let truncated = false;
    const directory = await opendir(path);
    for await (const entry of directory) {
      const child = join(path, entry.name);
      if (
        !entry.isDirectory() &&
        !(
          entry.isSymbolicLink() &&
          (await stat(child).then(
            (info) => info.isDirectory(),
            () => false,
          ))
        )
      )
        continue;
      if (entries.length === 2000) {
        truncated = true;
        break;
      }
      const isGitRoot = await lstat(join(child, ".git")).then(
        () => true,
        () => false,
      );
      entries.push({
        name: entry.name,
        path: child,
        hidden: entry.name.startsWith("."),
        isGitRoot,
      });
    }
    entries.sort(
      (a, b) =>
        a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) ||
        a.name.localeCompare(b.name),
    );
    return {
      path,
      displayPath: displayPath(path, home),
      home,
      parent: dirname(path) === path ? null : dirname(path),
      entries,
      truncated,
    };
  } catch (error) {
    return fileError(error);
  }
}
