import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import {
  defineExtension,
  section,
  type Extension,
} from "@earendil-works/pi-durable";
import { readFileSync } from "node:fs";
import {
  defineFacet,
  expectGranted,
  local,
  type Ctx,
  type Reference,
  type With,
} from "@alex/app/v1";
import { withoutAbortSignal, type Context } from "@alex/app/v1/node";
import { Extensions, InputGates, WorkerProcess } from "@alex/app/v1/worker";
import { Worktrees, WORKTREES_WORKER } from "./contract.ts";

type WorkerWorktrees = With<
  Reference<typeof Worktrees>,
  (typeof WORKTREES_WORKER)[number]
>;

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
/**
 * The worktree `cwd` works in, if it is under `<home>/worktrees/<id>/<repo name>`: its ID (the conversation that owns
 * it), its git branch, and the main checkout, read from git's files, so it is known before the first turn without
 * running git.
 */
function worktreeOf(home: string, cwd: string) {
  const holder = join(home, "worktrees");
  if (!inside(holder, cwd)) return undefined;
  const [id, name] = relative(holder, cwd).split(sep);
  if (!id || !name) return undefined;
  const root = join(holder, id, name);
  try {
    const link = readFileSync(join(root, ".git"), "utf8").trim();
    if (!link.startsWith("gitdir: ")) return undefined;
    const gitDir = resolve(root, link.slice("gitdir: ".length));
    const head = readFileSync(join(gitDir, "HEAD"), "utf8").trim();
    const ref = "ref: refs/heads/";
    const common = readFileSync(join(gitDir, "commondir"), "utf8").trim();
    return {
      id,
      branch: head.startsWith(ref) ? head.slice(ref.length) : undefined,
      main: dirname(resolve(gitDir, common)),
    };
  } catch {
    return undefined;
  }
}

/** The `worktree` prompt section; its text stays the same across turns, so it keeps the prompt cache. */
export function worktreeSection(cwd: string, branch: string, main: string) {
  return `This conversation works in its own git worktree at \`${cwd}\`, on git branch \`${branch}\`. The project's main checkout is at \`${main}\`. Make your changes here, not there, and don't switch git branches in this worktree. The worktree started without untracked files such as dependencies or \`.env\`; install or create what you need. Commit your work on this branch.`;
}

/** The `worktree` prompt section of a conversation that works in another conversation's worktree. */
export function sharedWorktreeSection(
  cwd: string,
  branch: string,
  main: string,
) {
  return `This conversation works in another conversation's git worktree at \`${cwd}\`, on git branch \`${branch}\`. The project's main checkout is at \`${main}\`. Another agent may be working in this folder. Don't switch git branches in this worktree.`;
}

/**
 * A conversation working in a worktree (under `<ALEX_HOME>/worktrees/`) learns where it is and what that means, and
 * its input is admitted only while the worktree is there: the server refuses it once removed, and holds a removal
 * off while input is being admitted.
 */
export default defineFacet((host) =>
  host.serve(WorktreePrompt, (_, self) => {
    const parts = self.registry(WorkerProcess);
    /** In a worktree: the worker's parts. Read at each use; a conversation's folder never changes. */
    const inWorktree = () => {
      const worker = parts.value;
      return worker &&
        inside(join(worker.init.home, "worktrees"), worker.init.meta.cwd)
        ? worker
        : undefined;
    };
    // The gate exists from the start and decides at each call, so no send comes before it.
    const extensions = self.writable<Readonly<Record<string, Extension>>>({});
    self.contribute(Extensions, extensions);
    // Synchronous, with no git process to wait for: set as this object activates, before any turn.
    self.open(
      async () => {
        const worker = inWorktree();
        if (!worker) return;
        const { cwd } = worker.init.meta;
        const found = worktreeOf(worker.init.home, cwd);
        if (!found?.branch) return;
        const text = (
          found.id === worker.init.conversation
            ? worktreeSection
            : sharedWorktreeSection
        )(cwd, found.branch, found.main);
        extensions.set({
          "alex.worktree": defineExtension({
            name: "alex.worktree",
            sections: [section("worktree", () => text)],
          }),
        });
      },
      () => {},
    );
    self.contribute(InputGates, {
      "alex.worktree": async (context) => {
        const worker = inWorktree();
        if (!worker) return;
        /** Calls the server's `Worktrees` as this worker, which names its own conversation. */
        const server = <T>(
          fn: (ref: WorkerWorktrees, ctx: Ctx) => Promise<T>,
          on: Context,
        ) =>
          worker.root(
            async (ctx) =>
              fn(
                expectGranted(
                  await ctx.get(Worktrees, {}),
                  ...WORKTREES_WORKER,
                ),
                ctx,
              ),
            on,
          );
        const { lease } = await server(
          (ref, ctx) => ref.admit({}, ctx),
          context,
        );
        return () =>
          server(async (ref, ctx) => {
            await ref.endAdmission({ lease }, ctx);
          }, withoutAbortSignal(context));
      },
    });
    return {};
  }),
);
