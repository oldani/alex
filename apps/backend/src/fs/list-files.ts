import { existsSync, readFileSync, statSync } from "node:fs";
import { opendir } from "node:fs/promises";
import { join } from "node:path";
import ignore from "ignore";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { ExecutionEnv } from "#src/harness/execution-env.ts";

export type ListedFile = { path: string; kind: "file" | "directory" };
export type Listing = { entries: ListedFile[]; truncated: boolean };
const MAX_ENTRIES = 50_000;
const EXCLUDE = ["node_modules", ".git"];
/** The fallback walk stops after this long, like `listFiles`'s own timeout. */
const WALK_TIMEOUT_MS = 10_000;

/** Lists a folder through its execution environment, or walks it when the environment can't list. */
export async function listFiles(
  env: ExecutionEnv,
  dir: string,
): Promise<Listing> {
  const result = await env.listFiles?.(
    ".",
    { exclude: EXCLUDE, maxEntries: MAX_ENTRIES },
    BACKGROUND_CONTEXT,
  );
  if (result?.ok) {
    const entries: ListedFile[] = [];
    for (const entry of result.value.entries) {
      if (entry.kind !== "symlink") {
        entries.push({ path: entry.path, kind: entry.kind });
        continue;
      }
      // Links are listed, not followed; one to a folder is offered as a folder.
      let kind: ListedFile["kind"] = "file";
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

/**
 * A bounded walk for environments without `listFiles`: breadth first, skipping `node_modules` and `.git`, and what
 * the `.gitignore` files met on the way exclude.
 */
async function walk(root: string): Promise<Listing> {
  const deadline = Date.now() + WALK_TIMEOUT_MS;
  const entries: ListedFile[] = [];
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
