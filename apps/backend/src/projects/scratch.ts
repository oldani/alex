import { randomUUID } from "node:crypto";
import { lstat, mkdir, realpath, readdir, rm } from "node:fs/promises";
import { dirname, isAbsolute, join, normalize, resolve, sep } from "node:path";

/** Host-only lifecycle operations; never expose these paths as arbitrary delete commands. */
export function createScratchStore(home: string) {
  const root = join(home, "scratch");
  async function scratchRoot() {
    await mkdir(root, { recursive: true, mode: 0o700 });
    // Do not allow a substituted scratch root to redirect creation/deletion.
    if ((await lstat(root)).isSymbolicLink())
      throw new Error("Scratch root must not be a symlink");
    return realpath(root);
  }
  async function createScratch() {
    const path = join(await scratchRoot(), randomUUID());
    await mkdir(path, { mode: 0o700 });
    return { path };
  }
  async function removeScratch(path: string) {
    const canonicalRoot = await scratchRoot();
    // Reject traversal syntax and aliases, even when they resolve back inside.
    if (
      !isAbsolute(path) ||
      path.split(sep).includes("..") ||
      normalize(path) !== path
    )
      throw new Error("Unsafe scratch path");
    if (dirname(path) !== canonicalRoot) throw new Error("Unsafe scratch path");
    let canonical: string;
    try {
      if ((await lstat(path)).isSymbolicLink())
        throw new Error("Unsafe scratch symlink");
      canonical = await realpath(path);
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT")
        return;
      throw error;
    }
    if (canonical !== path || dirname(canonical) !== canonicalRoot)
      throw new Error("Unsafe scratch path");
    await rm(canonical, { recursive: true, force: true });
  }
  async function sweepScratch(knownPaths: Iterable<string>) {
    const canonicalRoot = await scratchRoot();
    const known = new Set(
      await Promise.all(
        Array.from(knownPaths, (path) =>
          realpath(path).catch(() => resolve(path)),
        ),
      ),
    );
    for (const entry of await readdir(canonicalRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue; // Never follow symlinks during a sweep.
      const path = join(canonicalRoot, entry.name);
      const info = await lstat(path);
      if (!known.has(path) && info.mtimeMs < Date.now() - 3_600_000)
        await removeScratch(path);
    }
  }
  return { createScratch, removeScratch, sweepScratch };
}
export type ScratchStore = ReturnType<typeof createScratchStore>;
