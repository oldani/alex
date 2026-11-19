import {
  defineFacet,
  defineTable,
  domainError,
  eq,
  int,
  invalid,
  PluginError,
  ownerMethods,
  query,
  requireOwner,
  str,
} from "@alex/app/v1";
import {
  basename,
  canonicalHome,
  displayPath,
  followMissingFolders,
  isFolder,
  join,
  privateDirectory,
  realpath,
  relative,
  rm,
  withoutAbortSignal,
  type Context,
} from "@alex/app/v1/node";
import { ServerInfo } from "@alex/app/v1/server";
import { ProjectData } from "../projects/contract.ts";
import { StatusStore } from "../status/contract.ts";
import { WorktreeData, Worktrees, type Worktree } from "./contract.ts";
import * as git from "./git.ts";

/** One worktree per conversation, keyed by its ID. `removed` rows stay as tombstones for the conversation's page. */
const Rows = defineTable("worktrees", {
  version: 1,
  columns: {
    id: str(),
    projectId: str(),
    /** The main work tree's root at creation; git commands run from there. */
    repo: str(),
    /** `<ALEX_HOME>/worktrees/<id>/<repo name>`. */
    path: str(),
    /** The project's path below its git root. */
    subdir: str({ default: "" }),
    branch: str(),
    base: str(),
    baseCommit: str(),
    /** `creating`, `ready`, or `removed`. */
    state: str(),
    createdAt: int(),
    removedAt: int({ default: 0 }),
  },
  key: ["id"],
});
type Row = {
  id: string;
  projectId: string;
  repo: string;
  path: string;
  subdir: string;
  branch: string;
  base: string;
  baseCommit: string;
  state: string;
  createdAt: number;
};
const toWorktree = (row: Row, home: string, missing: boolean): Worktree => ({
  id: row.id,
  projectId: row.projectId,
  path: row.path,
  displayPath: displayPath(row.path, home),
  branch: row.branch,
  base: row.base,
  state: row.state === "removed" ? "removed" : "ready",
  missing: row.state === "ready" && missing,
  createdAt: row.createdAt,
});
const cwdOf = (row: Row) =>
  row.subdir ? join(row.path, row.subdir) : row.path;

export default defineFacet((host) => {
  host.serve(WorktreeData, (_, self) => {
    const info = self.get(ServerInfo, {}),
      projects = self.get(ProjectData, {}),
      statuses = self.get(StatusStore, {});
    const rows = self.table(Rows);
    const listing = self.query(
      rows,
      query(Rows).orderBy((r) => r.createdAt, "desc"),
      10000,
    );
    const home = self.open(
      async () => canonicalHome(),
      () => {},
    );
    const missing = followMissingFolders(self, listing, (rows) =>
      rows.filter((r) => r.state === "ready").map((r) => r.path),
    );
    const worktrees = self.derive([listing, missing], ([rows, missing]) =>
      rows
        .filter((r) => r.state !== "creating")
        .map((r) => toWorktree(r, home.value, missing[r.path] ?? false)),
    );
    /** The `<id>` folder that holds the worktree's checkout. */
    const holder = (id: string) => join(info.home.value, "worktrees", id);
    /** Mutations of one ID, one at a time. */
    const chains = new Map<string, Promise<unknown>>();
    function serial<T>(id: string, fn: () => Promise<T>): Promise<T> {
      const next = (chains.get(id) ?? Promise.resolve())
        .catch(() => {})
        .then(fn);
      chains.set(id, next);
      void next
        .catch(() => {})
        .finally(() => {
          if (chains.get(id) === next) chains.delete(id);
        });
      return next;
    }
    /** IDs whose worktree a create call made in this process: only those roll back. */
    const created = new Set<string>();
    /** Deletes the git branch a failed create made, unless something moved it since. */
    async function dropBranch(row: Row) {
      if ((await git.branchCommit(row.repo, row.branch)) === row.baseCommit)
        await git.deleteBranch(row.repo, row.branch);
    }
    /** Undoes a create that has no conversation: its checkout, its git branch if unmoved, its folder, its row. */
    async function undo(row: Row, ctx: Context) {
      if (await git.isWorkTree(row.path))
        await git.remove(row.repo, row.path, true);
      else await git.prune(row.repo);
      await rm(holder(row.id), { recursive: true, force: true });
      await dropBranch(row);
      await self.tx((tx) => tx.delete(rows, { id: row.id }), ctx);
    }
    async function ready(id: string, ctx: Context) {
      const row = await rows.get({ id }, ctx);
      if (row?.state !== "ready")
        throw domainError("worktree_not_found", "Worktree not found");
      return row;
    }
    async function status(row: Row) {
      return {
        changes: (await isFolder(row.path)) ? await git.changes(row.path) : 0,
        uniqueCommits: await git.uniqueCommits(row.repo, row.branch),
      };
    }
    // A `creating` row means Alex stopped during a create. A finished checkout is kept for the owner; anything else
    // is git's half-made metadata, which goes. Nothing else is removed at startup.
    self.onLive(async (ctx) => {
      const page = await rows.page(
        query(Rows)
          .where((r) => eq(r.state, "creating"))
          .orderBy((r) => r.id, "asc"),
        10000,
        ctx,
      );
      for (const row of page.items)
        try {
          if (await git.isWorkTree(row.path))
            await self.tx(
              (tx) => tx.update(rows, { id: row.id }, { state: "ready" }),
              ctx,
            );
          else await undo(row, ctx);
        } catch (error) {
          console.error(`worktrees: couldn't recover ${row.id}`, error);
        }
    });
    return {
      worktrees,
      create: ({ id, projectId, worktree: { base, branch } }, call) =>
        serial(id, async () => {
          const ctx = withoutAbortSignal(call);
          const existing = await rows.get({ id }, ctx);
          if (existing) {
            if (existing.state === "ready" && existing.branch === branch)
              return {
                worktree: toWorktree(existing, home.value, false),
                cwd: cwdOf(existing),
              };
            throw invalid("args", "Conversation ID already has a worktree");
          }
          const project = projects.projects.value.find(
            (p) => p.id === projectId,
          );
          if (!project || !(await isFolder(project.path)))
            throw domainError(
              "project_missing",
              "Choose an existing project folder",
            );
          const top = await git.topLevel(project.path);
          if (top === null) throw domainError("not_git", "Not a git project");
          const repo = await realpath(top);
          await git.validBranch(repo, branch);
          if (await git.branchExists(repo, branch))
            throw domainError(
              "branch_exists",
              `Git branch "${branch}" already exists`,
            );
          const row: Row = {
            id,
            projectId,
            repo,
            path: join(holder(id), basename(repo)),
            subdir: relative(repo, project.path),
            branch,
            base,
            baseCommit: await git.resolve(repo, base),
            state: "creating",
            createdAt: Date.now(),
          };
          await self.tx((tx) => tx.put(rows, { ...row, removedAt: 0 }), ctx);
          try {
            await privateDirectory(holder(id));
            await git.add(repo, row.path, branch, row.baseCommit);
          } catch (error) {
            await undo(row, ctx).catch((cleanup) =>
              console.error(`worktrees: couldn't undo ${id}`, cleanup),
            );
            if (error instanceof PluginError) throw error;
            throw domainError(
              "worktree_failed",
              `Couldn't create the worktree: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
          await self.tx(
            (tx) => tx.update(rows, { id }, { state: "ready" }),
            ctx,
          );
          created.add(id);
          return {
            worktree: toWorktree({ ...row, state: "ready" }, home.value, false),
            cwd: cwdOf(row),
          };
        }),
      rollback: ({ id }, call) =>
        serial(id, async () => {
          if (!created.delete(id)) return null;
          const ctx = withoutAbortSignal(call);
          const row = await rows.get({ id }, ctx);
          if (row?.state === "ready")
            await undo(row, ctx).catch((error) =>
              console.error(`worktrees: couldn't roll back ${id}`, error),
            );
          return null;
        }),
      status: async ({ id }, ctx) => status(await ready(id, ctx)),
      remove: ({ id, deleteBranch, confirmed }, call) =>
        serial(id, async () => {
          const ctx = withoutAbortSignal(call);
          const row = await ready(id, ctx);
          if (statuses.statuses.value[id]?.working)
            throw domainError(
              "worktree_busy",
              "The conversation is working. Stop it first.",
            );
          const now = await status(row);
          if (
            now.changes > confirmed.changes ||
            (deleteBranch && now.uniqueCommits > confirmed.uniqueCommits)
          )
            throw domainError(
              "worktree_changed",
              "The worktree changed since you looked",
              now,
            );
          if (await isFolder(row.path))
            await git.remove(row.repo, row.path, now.changes > 0);
          else await git.prune(row.repo);
          await rm(holder(id), { recursive: true, force: true });
          let branchDeleted = false;
          if (deleteBranch && (await git.branchExists(row.repo, row.branch))) {
            await git.deleteBranch(row.repo, row.branch);
            branchDeleted = true;
          }
          await self.tx(
            (tx) =>
              tx.update(
                rows,
                { id },
                { state: "removed", removedAt: Date.now() },
              ),
            ctx,
          );
          return { branchDeleted };
        }),
    };
  });
  host.serve(Worktrees, (_, principal, self) => {
    requireOwner(principal);
    const data = self.get(WorktreeData, {});
    return {
      variant: "owner",
      members: {
        worktrees: data.worktrees,
        ...ownerMethods(data, ["status", "remove"]),
      },
    };
  });
});
