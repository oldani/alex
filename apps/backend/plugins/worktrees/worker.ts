import {
  defineExtension,
  section,
  type Extension,
} from "@earendil-works/pi-durable";
import { defineFacet, local } from "@alex/app/v1";
import {
  dirname,
  isAbsolute,
  join,
  relative,
  runGit,
  sep,
} from "@alex/app/v1/node";
import { Extensions, WorkerProcess } from "@alex/app/v1/worker";

const WorktreePrompt = local("alex.worktree-prompt", {
  version: 1,
  params: {},
  members: {},
});

/** Whether `path` is inside `parent`. */
function inside(parent: string, path: string) {
  const rest = relative(parent, path);
  return (
    rest !== "" &&
    rest !== ".." &&
    !rest.startsWith(`..${sep}`) &&
    !isAbsolute(rest)
  );
}
async function git(cwd: string, args: string[]) {
  const result = await runGit(args, { cwd });
  return result.code === 0 ? result.stdout.toString().trim() : null;
}

/** The `worktree` prompt section; its text stays the same across turns, so it keeps the prompt cache. */
export function worktreeSection(cwd: string, branch: string, main: string) {
  return `This conversation works in its own git worktree at \`${cwd}\`, on git branch \`${branch}\`. The project's main checkout is at \`${main}\`. Make your changes here, not there, and don't switch git branches in this worktree. The worktree started without untracked files such as dependencies or \`.env\`; install or create what you need. Commit your work on this branch.`;
}

/** A conversation working in a worktree (under `<ALEX_HOME>/worktrees/`) learns where it is and what that means. */
export default defineFacet((host) =>
  host.serve(WorktreePrompt, (_, self) => {
    const parts = self.registry(WorkerProcess);
    const extensions = self.writable<Readonly<Record<string, Extension>>>({});
    self.contribute(Extensions, extensions);
    // A conversation's folder never changes, so this is decided once, when the worker's parts are known.
    self.open(
      async () => {
        const worker = parts.value;
        if (!worker) return;
        const { cwd } = worker.init.meta;
        if (!inside(join(worker.init.home, "worktrees"), cwd)) return;
        const [commonDir, branch] = await Promise.all([
          git(cwd, ["rev-parse", "--path-format=absolute", "--git-common-dir"]),
          git(cwd, ["symbolic-ref", "--short", "HEAD"]),
        ]);
        if (!commonDir || !branch) return;
        const text = worktreeSection(cwd, branch, dirname(commonDir));
        extensions.set({
          "alex.worktree": defineExtension({
            name: "alex.worktree",
            sections: [section("worktree", () => text)],
          }),
        });
      },
      () => {},
    );
    return {};
  }),
);
