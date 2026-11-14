import {
  runGit,
  join,
  realpath,
  mkdir,
  readFile,
  writeFile,
  copyFile,
  readdir,
  stat,
  conversationDirectory,
} from "@alex/app/v1/node";

export type Snapshot = { tree: string; head: string | null; at: number };
export type SnapshotStore = NonNullable<
  Awaited<ReturnType<typeof openSnapshotStore>>
>;
const MAX_UNTRACKED_BYTES = 2 * 1024 * 1024;
const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

/**
 * The conversation's snapshot store: a bare repository in its worker folder that borrows the project's objects
 * through alternates, so deleting the conversation deletes its snapshots. `null` outside a git repository.
 */
export async function openSnapshotStore(options: {
  cwd: string;
  home: string;
  id: string;
}) {
  const { cwd, home, id } = options;
  const project = (args: readonly string[]) =>
    runGit(["-C", cwd, ...args], { cwd });
  const detected = await project([
    "rev-parse",
    "--show-toplevel",
    "--path-format=absolute",
    "--git-common-dir",
    "--git-dir",
  ]);
  if (detected.code) return null;
  const [root, common, gitDir] = await Promise.all(
    detected.stdout
      .toString()
      .trimEnd()
      .split("\n")
      .map((path) => realpath(path)),
  );
  if (!root || !common || !gitDir)
    throw new Error("Invalid git repository paths");
  const prefix = (await project(["rev-parse", "--show-prefix"])).stdout
    .toString()
    .trimEnd();
  const conversation = conversationDirectory(home, id);
  const directory = join(conversation, "snapshots.git");
  const index = join(conversation, "snapshot.index");
  if (!(await exists(join(directory, "HEAD")))) {
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const init = await runGit(["init", "--bare", "-q", directory], { cwd });
    if (init.code) throw new Error(init.stderr);
  }
  // Rewritten at each open: the project may have moved since.
  await writeFile(
    join(directory, "objects/info/alternates"),
    `${common}/objects\n`,
  );
  const git = (args: readonly string[]) =>
    runGit(
      [
        `--git-dir=${directory}`,
        `--work-tree=${root}`,
        "-c",
        "core.fsmonitor=false",
        "-c",
        "core.splitIndex=false",
        "-c",
        "core.quotepath=false",
        "-c",
        "gc.auto=0",
        "-c",
        "core.hooksPath=/dev/null",
        ...args,
      ],
      { cwd: root, env: { GIT_INDEX_FILE: index } },
    );
  const checked = async (args: readonly string[]) => {
    const result = await git(args);
    if (result.code) throw new Error(result.stderr);
    return result.stdout;
  };
  const head = async () => {
    const result = await project(["rev-parse", "--verify", "-q", "HEAD"]);
    return result.code ? null : result.stdout.toString().trim();
  };
  // Seed the private index from the project's so the first snapshot doesn't hash every tracked file.
  if (!(await exists(index))) {
    if (
      (await exists(join(gitDir, "index"))) &&
      !(await readdir(gitDir)).some((p) => p.startsWith("sharedindex."))
    )
      await copyFile(join(gitDir, "index"), index);
    else {
      const current = await head();
      await checked(
        current ? ["read-tree", current] : ["read-tree", "--empty"],
      );
    }
  }
  const pathspec = `:(top)${prefix}`;
  const exclude = (path: string) => `:(exclude,literal,top)${path}`;
  let excludes: Buffer | undefined;
  return {
    root,
    gitDir,
    prefix,
    git,
    project,
    pathspec,
    async repo() {
      const branch = await project(["symbolic-ref", "--short", "-q", "HEAD"]);
      return {
        root,
        branch: branch.code ? null : branch.stdout.toString().trim(),
        head: await head(),
      };
    },
    async snapshot(): Promise<Snapshot> {
      const at = Date.now();
      // The project's own excludes apply to snapshots too; copy them only when they change.
      const current = await readFile(join(common, "info/exclude")).catch(() =>
        Buffer.alloc(0),
      );
      if (!excludes?.equals(current)) {
        await writeFile(join(directory, "info/exclude"), current);
        excludes = current;
      }
      const untracked = (
        await checked([
          "ls-files",
          "--others",
          "--exclude-standard",
          "-z",
          "--",
          pathspec,
        ])
      )
        .toString()
        .split("\0")
        .filter(Boolean);
      const skipped: string[] = [];
      for (const path of untracked) {
        const info = await stat(join(root, path)).catch(() => null);
        if (info && info.size > MAX_UNTRACKED_BYTES)
          skipped.push(exclude(path));
      }
      // Git refuses nested repositories without a commit; leave each one out and try again.
      while (true) {
        const added = await git(["add", "-A", "--", pathspec, ...skipped]);
        if (!added.code) break;
        const nested = /'([^']+)' does not have a commit checked out/.exec(
          added.stderr,
        )?.[1];
        const path = nested?.replace(/\/$/, "");
        if (!path || skipped.includes(exclude(path)))
          throw new Error(added.stderr);
        skipped.push(exclude(path));
      }
      const tree = (await checked(["write-tree"])).toString().trim();
      return { tree, head: await head(), at };
    },
  };
}
