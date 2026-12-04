import { realpath, stat, readFile } from "node:fs/promises";
import { isAbsolute, join, dirname, relative, sep } from "node:path";
import { invalid, forbidden } from "@alex/app/v1";
import type { Side } from "./contract.ts";

/** Rejects paths that aren't plain relative paths, or that reach into `.git`. */
export function validPath(path: string) {
  if (
    !path ||
    isAbsolute(path) ||
    path.startsWith("~") ||
    path.includes("\0") ||
    path.includes("\\") ||
    path
      .split("/")
      .some((p) => !p || p === "." || p === ".." || p.toLowerCase() === ".git")
  )
    throw invalid("args", "Invalid file path");
}
/** `path` inside the folder on disk: symlinks that leave it are refused. */
export async function checkedPath(cwd: string, path: string) {
  validPath(path);
  const root = await realpath(cwd);
  const target = join(root, path);
  let ancestor = target;
  while (true) {
    try {
      const actual = await realpath(ancestor);
      const rel = relative(root, actual);
      if (rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel))
        throw forbidden("File leaves the conversation folder");
      return target;
    } catch (error) {
      if (
        !(error instanceof Error) ||
        !("code" in error) ||
        (error.code !== "ENOENT" && error.code !== "ENOTDIR")
      )
        throw error;
      const parent = dirname(ancestor);
      if (parent === ancestor) throw error;
      ancestor = parent;
    }
  }
}
export const MAX_FILE_BYTES = 1024 * 1024;
export function textSide(bytes: Buffer): Side {
  return bytes.subarray(0, 8000).includes(0)
    ? { kind: "binary", size: bytes.length }
    : { kind: "text", text: bytes.toString("utf8") };
}
export async function diskSide(cwd: string, path: string): Promise<Side> {
  const target = await checkedPath(cwd, path);
  try {
    const info = await stat(target);
    if (!info.isFile()) return { kind: "missing" };
    if (info.size > MAX_FILE_BYTES)
      return { kind: "tooLarge", size: info.size };
    const bytes = await readFile(target);
    return bytes.length > MAX_FILE_BYTES
      ? { kind: "tooLarge", size: bytes.length }
      : textSide(bytes);
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      (error.code === "ENOENT" || error.code === "ENOTDIR")
    )
      return { kind: "missing" };
    throw error;
  }
}
