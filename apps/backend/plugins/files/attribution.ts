import type { FileChange } from "./contract.ts";
import type { Snapshot, SnapshotStore } from "./store.ts";
type Store = NonNullable<SnapshotStore>;
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

export async function changedFiles(
  store: Store,
  start: string,
  end: string,
  paths?: string[],
): Promise<FileChange[]> {
  if (start === end || paths?.length === 0) return [];
  const scope = paths
    ? paths.map((p) => `:(literal,top)${store.prefix}${p}`)
    : [store.pathspec];
  const args = ["diff-tree", "-r", "-z", "--no-renames"];
  const missingObject =
    /bad tree object|not a tree object|unable to read|invalid object|bad object/;
  const named = await store.git([
    ...args,
    "--name-status",
    start,
    end,
    "--",
    ...scope,
  ]);
  if (named.code) {
    if (!paths || !missingObject.test(named.stderr))
      throw new Error(named.stderr);
    // A retained tree may still depend on project objects that its own GC pruned.
    return paths.map((path) => ({
      path,
      status: "modified",
      additions: 0,
      deletions: 0,
      binary: false,
    }));
  }
  const names = named.stdout.toString().split("\0");
  const counted = await store.git([
    ...args,
    "--numstat",
    start,
    end,
    "--",
    ...scope,
  ]);
  if (counted.code && !missingObject.test(counted.stderr))
    throw new Error(counted.stderr);
  const counts = counted.code ? [] : counted.stdout.toString().split("\0");
  const stats = new Map<
    string,
    { additions: number; deletions: number; binary: boolean }
  >();
  for (const line of counts) {
    const match = /^([^\t]+)\t([^\t]+)\t([\s\S]+)$/.exec(line);
    if (!match) continue;
    const [, a, d, path] = match;
    if (path)
      stats.set(path, {
        additions: Number(a) || 0,
        deletions: Number(d) || 0,
        binary: a === "-",
      });
  }
  const files: FileChange[] = [];
  for (let i = 0; i + 1 < names.length; i += 2) {
    const status = names[i],
      path = names[i + 1];
    if (!path) continue;
    files.push({
      path: path.slice(store.prefix.length),
      status:
        status === "A" ? "added" : status === "D" ? "deleted" : "modified",
      additions: 0,
      deletions: 0,
      binary: false,
      ...stats.get(path),
    });
  }
  return files;
}

export async function countedFiles(
  store: Store,
  start: Snapshot,
  end: Snapshot,
) {
  const candidates = await changedFiles(store, start.tree, end.tree);
  if (start.head === end.head || candidates.length === 0) return candidates;
  const dirty = new Set(
    [
      ...(await changedFiles(store, start.head ?? EMPTY_TREE, start.tree)),
      ...(await changedFiles(store, end.head ?? EMPTY_TREE, end.tree)),
    ].map((f) => f.path),
  );
  if (end.head) {
    const commits = await store.project([
      "log",
      "--format=",
      "--name-only",
      "-z",
      `--since=@${Math.floor(start.at / 1000)}`,
      start.head ? `${start.head}..${end.head}` : end.head,
      "--",
      store.pathspec,
    ]);
    if (commits.code) throw new Error(commits.stderr);
    for (const path of commits.stdout.toString().split("\0").filter(Boolean))
      dirty.add(path.replace(/^\n/, "").slice(store.prefix.length));
  }
  return candidates.filter((f) => dirty.has(f.path));
}
