import { randomUUID } from "node:crypto";
import { lstat, mkdir, realpath, readdir, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import { errno } from "../fs/directories.js";

const NAME = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ORPHAN_AGE_MS = 3_600_000;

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
  /**
   * Removes a folder this store created: exactly `<canonical root>/<uuid>`, and a real directory.
   * Any other spelling (`..`, `.`, trailing slash, nested path, alias) fails the shape check.
   */
  async function removeScratch(path: string) {
    const name = basename(path);
    if (!NAME.test(name) || path !== join(await scratchRoot(), name))
      throw new Error("Unsafe scratch path");
    try {
      if (!(await lstat(path)).isDirectory())
        throw new Error("Unsafe scratch path");
    } catch (error) {
      if (errno(error) === "ENOENT") return;
      throw error;
    }
    await rm(path, { recursive: true, force: true });
  }
  /** Removes folders older than an hour that no conversation references (a crash between folder and conversation). */
  async function sweepScratch(knownPaths: Iterable<string>) {
    const canonicalRoot = await scratchRoot();
    // Canonical, like the folders below, so another spelling of a referenced path still keeps it.
    const known = new Set(
      await Promise.all(
        Array.from(knownPaths, (path) => realpath(path).catch(() => path)),
      ),
    );
    for (const entry of await readdir(canonicalRoot, { withFileTypes: true })) {
      // Never follow symlinks or touch names this store didn't create.
      if (!entry.isDirectory() || !NAME.test(entry.name)) continue;
      const path = join(canonicalRoot, entry.name);
      if (known.has(path)) continue;
      if ((await lstat(path)).mtimeMs < Date.now() - ORPHAN_AGE_MS)
        await removeScratch(path);
    }
  }
  return { createScratch, removeScratch, sweepScratch };
}
export type ScratchStore = ReturnType<typeof createScratchStore>;
