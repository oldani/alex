import type { FileChange } from "./contract.ts";
import type { Snapshot, SnapshotStore } from "./store.ts";
const EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const MISSING_OBJECT =
  /bad tree object|not a tree object|unable to read|invalid object|bad object/;
const STATUS = { A: "added", D: "deleted" } as const;

/** Files that differ between two trees, with line counts; `paths` limits it to those files. */
export async function changedFiles(
  store: SnapshotStore,
  start: string,
  end: string,
  paths?: readonly string[],
): Promise<FileChange[]> {
  if (start === end || paths?.length === 0) return [];
  const scope = paths
    ? paths.map((p) => `:(literal,top)${store.prefix}${p}`)
    : [store.pathspec];
  const diff = (format: string) =>
    store.git([
      "diff-tree",
      "-r",
      "-z",
      "--no-renames",
      format,
      start,
      end,
      "--",
      ...scope,
    ]);
  const named = await diff("--name-status");
  if (named.code) {
    if (!paths || !MISSING_OBJECT.test(named.stderr))
      throw new Error(named.stderr);
    // The project's own GC pruned a tree this one shared: what changed is known, not how.
    return paths.map((path) => ({
      path,
      status: "modified",
      additions: 0,
      deletions: 0,
      binary: false,
    }));
  }
  const counted = await diff("--numstat");
  if (counted.code && !MISSING_OBJECT.test(counted.stderr))
    throw new Error(counted.stderr);
  const stats = new Map<
    string,
    { additions: number; deletions: number; binary: boolean }
  >();
  for (const line of counted.code
    ? []
    : counted.stdout.toString().split("\0")) {
    const match = /^([^\t]+)\t([^\t]+)\t([\s\S]+)$/.exec(line);
    if (match?.[3])
      stats.set(match[3], {
        additions: Number(match[1]) || 0,
        deletions: Number(match[2]) || 0,
        binary: match[1] === "-",
      });
  }
  const names = named.stdout.toString().split("\0");
  const files: FileChange[] = [];
  for (let i = 0; i + 1 < names.length; i += 2) {
    const status = names[i] as string,
      path = names[i + 1];
    if (!path) continue;
    files.push({
      path: path.slice(store.prefix.length),
      status: STATUS[status as keyof typeof STATUS] ?? "modified",
      additions: 0,
      deletions: 0,
      binary: false,
      ...stats.get(path),
    });
  }
  return files;
}

/**
 * What a tool round authored: files that differ between its snapshots, less those only a HEAD move changed. A file
 * counts if it was dirty at either end or is in a commit made during the round.
 */
export async function authoredFiles(
  store: SnapshotStore,
  start: Snapshot,
  end: Snapshot,
): Promise<FileChange[]> {
  const candidates = await changedFiles(store, start.tree, end.tree);
  if (start.head === end.head || candidates.length === 0) return candidates;
  const dirty = new Set(
    [
      ...(await changedFiles(store, start.head ?? EMPTY_TREE, start.tree)),
      ...(await changedFiles(store, end.head ?? EMPTY_TREE, end.tree)),
    ].map((f) => f.path),
  );
  if (end.head) {
    // Commits the round made have a committer date after it started; an older branch checked out does not.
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
    for (const path of commits.stdout.toString().split("\0"))
      if (path.trim()) dirty.add(path.trim().slice(store.prefix.length));
  }
  return candidates.filter((f) => dirty.has(f.path));
}
