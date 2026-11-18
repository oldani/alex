/**
 * Records each `vite build` in `dist/.alex-build.json`: a build ID that the page knows as `__ALEX_BUILD__`, the hash
 * of every file the build read, and the assets it wrote. Alex's updates coordinator compares the hashes to tell
 * whether the web app changed, and a page reloads when the server names a build other than its own.
 *
 * `dist/` is never emptied. Each build deletes the assets that neither it nor the previous build wrote, so a page that
 * still runs the previous build can load its lazy chunks.
 */
import { createHash, randomUUID } from "node:crypto";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import type { Plugin } from "vite";

export type BuildRecord = {
  id: string;
  /** Absolute path to the SHA-256 of its bytes, hex. */
  inputs: Record<string, string>;
  /** Files under dist/assets that this build wrote, relative to dist. */
  files: string[];
  /** The previous build's `files`. */
  previous: string[];
};

export const RECORD_FILE = ".alex-build.json";

/** The files in `assets` (relative to dist) that neither `record` nor the build before it wrote. */
export function prunable(
  assets: readonly string[],
  record: Pick<BuildRecord, "files" | "previous">,
): string[] {
  const kept = new Set([...record.files, ...record.previous]);
  return assets.filter((file) => !kept.has(file));
}

async function readRecord(path: string): Promise<BuildRecord | undefined> {
  try {
    return JSON.parse(await readFile(path, "utf8")) as BuildRecord;
  } catch {
    return undefined;
  }
}

async function listFiles(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(dir, {
      recursive: true,
      withFileTypes: true,
    });
    return entries
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name));
  } catch {
    return [];
  }
}

export function buildRecord(): Plugin {
  const id = randomUUID();
  let root = "";
  let dist = "";
  let building = false;
  const inputs = new Set<string>();
  const files = new Set<string>();
  return {
    name: "alex:build-record",
    config: (_, { command }) => ({
      define: {
        __ALEX_BUILD__: command === "build" ? JSON.stringify(id) : "null",
      },
    }),
    configResolved(config) {
      root = config.root;
      dist = join(config.root, config.build.outDir);
      building = config.command === "build";
    },
    generateBundle(_, bundle) {
      for (const output of Object.values(bundle)) {
        if (output.fileName.startsWith("assets/")) files.add(output.fileName);
        if (output.type !== "chunk") continue;
        for (const module of output.moduleIds) {
          if (module.startsWith("\0")) continue;
          const path = module.split("?")[0] ?? "";
          if (!isAbsolute(path) || path.split(sep).includes("node_modules"))
            continue;
          inputs.add(path);
        }
      }
    },
    async closeBundle() {
      if (!building) return;
      for (const file of [
        "index.html",
        "vite.config.ts",
        "build-record.ts",
        "package.json",
        "../../package-lock.json",
      ])
        inputs.add(join(root, file));
      for (const file of await listFiles(join(root, "public")))
        inputs.add(file);
      const hashes: Record<string, string> = {};
      for (const path of [...inputs].sort()) {
        try {
          hashes[path] = createHash("sha256")
            .update(await readFile(path))
            .digest("hex");
        } catch {
          // A module without a file (a virtual one) isn't an input.
        }
      }
      const path = join(dist, RECORD_FILE);
      const record: BuildRecord = {
        id,
        inputs: hashes,
        files: [...files].sort(),
        previous: (await readRecord(path))?.files ?? [],
      };
      const assets = (await listFiles(join(dist, "assets"))).map((file) =>
        relative(dist, file).split(sep).join("/"),
      );
      for (const file of prunable(assets, record))
        await rm(join(dist, file), { force: true });
      await writeFile(path, `${JSON.stringify(record, null, 2)}\n`);
    },
  };
}
