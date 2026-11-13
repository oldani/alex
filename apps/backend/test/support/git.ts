import { mkdtemp, writeFile, rm, readdir, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { runGit } from "../../src/app/v1/node/git-process.ts";
export async function gitRepo() {
  const path = await mkdtemp(join(tmpdir(), "alex-git-"));
  const git = async (...args: string[]) => {
    const r = await runGit(args, { cwd: path });
    if (r.code) throw new Error(r.stderr);
    return r.stdout.toString().trim();
  };
  await git("init", "-q", "-b", "main");
  await git("config", "user.name", "Alex test");
  await git("config", "user.email", "alex@example.test");
  await writeFile(join(path, "a.txt"), "a\n");
  await writeFile(join(path, "b.txt"), "b\n");
  await git("add", ".");
  await git("commit", "-qm", "initial");
  return { path, git, close: () => rm(path, { recursive: true, force: true }) };
}
export async function directoryHash(path: string): Promise<string> {
  const hash = createHash("sha256");
  for (const entry of (await readdir(path, { withFileTypes: true })).sort(
    (a, b) => a.name.localeCompare(b.name),
  )) {
    hash.update(entry.name);
    hash.update(
      entry.isDirectory()
        ? await directoryHash(join(path, entry.name))
        : await readFile(join(path, entry.name)),
    );
  }
  return hash.digest("hex");
}
