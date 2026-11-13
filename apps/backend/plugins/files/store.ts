import {
  runGit,
  join,
  realpath,
  createHash,
  mkdir,
  mkdtemp,
  readFile,
  writeFile,
  copyFile,
  rename,
  readdir,
  stat,
  rm,
  open,
  conversationDirectory,
} from "@alex/app/v1/node";

export type Snapshot = { tree: string; head: string | null; at: number };
export type SnapshotStore = Awaited<ReturnType<typeof openSnapshotStore>>;
const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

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
  const lines = detected.stdout.toString().trimEnd().split("\n");
  const [root, common, gitDir] = await Promise.all(
    lines.map((path) => realpath(path)),
  );
  if (!root || !common || !gitDir)
    throw new Error("Invalid git repository paths");
  const prefix = (await project(["rev-parse", "--show-prefix"])).stdout
    .toString()
    .trimEnd();
  const key = createHash("sha256").update(common).digest("hex").slice(0, 16);
  const parent = join(home, "snapshots");
  const directory = join(parent, key);
  await mkdir(parent, { recursive: true, mode: 0o700 });
  if (!(await exists(directory))) {
    const temp = await mkdtemp(join(parent, `${key}-`));
    try {
      const init = await runGit(["init", "--bare", "-q", temp], { cwd });
      if (init.code) throw new Error(init.stderr);
      await writeFile(
        join(temp, "objects/info/alternates"),
        `${common}/objects\n`,
      );
      try {
        await rename(temp, directory);
      } catch (error) {
        if (!(await exists(directory))) throw error;
      }
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  }
  const index = join(conversationDirectory(home, id), "snapshot.index");
  const git = (args: readonly string[], input?: string) =>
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
      {
        cwd: root,
        env: { GIT_INDEX_FILE: index },
        ...(input === undefined ? {} : { input }),
      },
    );
  const checked = async (args: readonly string[], input?: string) => {
    const result = await git(args, input);
    if (result.code) throw new Error(result.stderr);
    return result.stdout;
  };
  const head = async () => {
    const result = await project(["rev-parse", "--verify", "-q", "HEAD"]);
    return result.code ? null : result.stdout.toString().trim();
  };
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
  let lastMaintenance = 0;
  return {
    root,
    common,
    gitDir,
    prefix,
    directory,
    git,
    checked,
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
      const excludes = await readFile(join(common, "info/exclude")).catch(() =>
        Buffer.alloc(0),
      );
      const previous = await readFile(join(directory, "info/exclude")).catch(
        () => Buffer.alloc(0),
      );
      if (!excludes.equals(previous))
        await writeFile(join(directory, "info/exclude"), excludes);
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
        if (info && info.size > 2 * 1024 * 1024)
          skipped.push(`:(exclude,literal,top)${path}`);
      }
      let added = await git(["add", "-A", "--", pathspec, ...skipped]);
      if (added.code) {
        const nested = /'([^']+)' does not have a commit checked out/.exec(
          added.stderr,
        )?.[1];
        if (nested)
          added = await git([
            "add",
            "-A",
            "--",
            pathspec,
            ...skipped,
            `:(exclude,literal,top)${nested.replace(/\/$/, "")}`,
          ]);
        if (added.code) throw new Error(added.stderr);
      }
      const tree = (await checked(["write-tree"])).toString().trim();
      return { tree, head: await head(), at };
    },
    async retain(snapshots: Snapshot[]) {
      const trees = [...new Set(snapshots.map((s) => s.tree))];
      await checked(
        ["update-ref", "--stdin"],
        trees
          .map((tree) => `update refs/alex/${id}/${tree} ${tree}\n`)
          .join(""),
      );
    },
    async maintain() {
      if (Date.now() - lastMaintenance < 600_000) return;
      lastMaintenance = Date.now();
      const lock = join(directory, "alex-maintenance.lock");
      const info = await stat(lock).catch(() => null);
      if (info && Date.now() - info.mtimeMs > 600_000)
        await rm(lock, { force: true });
      const handle = await open(lock, "wx", 0o600).catch(() => null);
      if (!handle) return;
      try {
        const refs = (
          await checked(["for-each-ref", "--format=%(refname)", "refs/alex/"])
        )
          .toString()
          .trim()
          .split("\n")
          .filter(Boolean);
        const dead: string[] = [];
        for (const ref of refs) {
          const conversation = ref.split("/")[2];
          if (
            conversation &&
            !(await exists(conversationDirectory(home, conversation)))
          )
            dead.push(`delete ${ref}\n`);
        }
        if (dead.length)
          await checked(["update-ref", "--stdin"], dead.join(""));
        await checked(["pack-refs", "--all"]);
        await checked(["repack", "-a", "-d", "-l", "-q"]);
        await checked(["prune", "--expire=1.hour.ago"]);
      } finally {
        await handle.close();
        await rm(lock, { force: true });
      }
    },
  };
}
