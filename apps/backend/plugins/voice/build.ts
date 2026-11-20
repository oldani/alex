import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  access,
  copyFile,
  readdir,
  readFile,
  rename,
  rm,
  stat,
} from "node:fs/promises";
import { constants } from "node:fs";
import { release } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { privateDirectory } from "@alex/app/v1/node";

const exec = promisify(execFile);
const UNSUPPORTED =
  "Hands-free needs macOS 15 or later with the Xcode command line tools.";

export class BuildError extends Error {
  constructor(
    readonly reason: "unsupported" | "build",
    message: string,
  ) {
    super(message);
  }
}

export async function sourceHash(nativeDir: string) {
  async function sources(folder: string): Promise<string[]> {
    const entries = await readdir(join(nativeDir, folder), {
      withFileTypes: true,
    });
    return (
      await Promise.all(
        entries.map((entry) => {
          const path = join(folder, entry.name);
          return entry.isDirectory() ? sources(path) : [path];
        }),
      )
    ).flat();
  }
  const files = [
    "Package.swift",
    "Package.resolved",
    ...(await sources("Sources")),
  ];
  const hash = createHash("sha256");
  for (const path of files.sort()) {
    hash
      .update(path)
      .update("\0")
      .update(
        createHash("sha256")
          .update(await readFile(join(nativeDir, path)))
          .digest(),
      );
  }
  return hash.digest("hex").slice(0, 16);
}

export async function ensureHelper(
  home: string,
  nativeDir: string,
  onBuild: () => void,
): Promise<string> {
  if (process.platform !== "darwin" || Number(release().split(".")[0]) < 24)
    throw new BuildError("unsupported", UNSUPPORTED);
  try {
    await exec("swift", ["--version"], { timeout: 30_000 });
  } catch {
    throw new BuildError("unsupported", UNSUPPORTED);
  }
  try {
    const hash = await sourceHash(nativeDir);
    const cache = join(home, "cache/voice");
    const target = join(cache, hash);
    const binary = join(target, "alex-voice");
    if (
      await access(binary, constants.X_OK).then(
        () => true,
        () => false,
      )
    )
      return binary;

    onBuild();
    await privateDirectory(cache);
    const scratch = join(cache, "build");
    // Use one output stream so the last 4 KiB retain Swift's diagnostic order.
    await new Promise<void>((resolve, reject) => {
      const child = execFile(
        "swift",
        [
          "build",
          "-c",
          "release",
          "--package-path",
          nativeDir,
          "--scratch-path",
          scratch,
        ],
        { timeout: 20 * 60_000, maxBuffer: 32 * 1024 * 1024 },
        (error) =>
          error ? reject(new Error(tail.trim() || error.message)) : resolve(),
      );
      let tail = "";
      for (const stream of [child.stdout, child.stderr]) {
        stream?.on("data", (chunk: Buffer) => {
          tail = (tail + chunk.toString()).slice(-4096);
        });
      }
    });
    await privateDirectory(target);
    const temp = join(target, randomUUID());
    try {
      await copyFile(join(scratch, "release", "alex-voice"), temp);
      await rename(temp, binary);
    } finally {
      await rm(temp, { force: true });
    }

    const older = (await readdir(cache, { withFileTypes: true })).filter(
      (entry) =>
        entry.isDirectory() &&
        entry.name !== hash &&
        /^[a-f0-9]{16}$/.test(entry.name),
    );
    const dated = await Promise.all(
      older.map(async ({ name }) => {
        const path = join(cache, name);
        return { path, mtime: (await stat(path)).mtimeMs };
      }),
    );
    dated.sort((a, b) => b.mtime - a.mtime);
    await Promise.all(
      dated
        .slice(1)
        .map(({ path }) => rm(path, { recursive: true, force: true })),
    );
    return binary;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new BuildError("build", message.slice(-4096));
  }
}
