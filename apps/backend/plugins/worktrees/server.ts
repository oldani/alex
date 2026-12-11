import { randomUUID } from "node:crypto";
import { realpath, rmdir } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import {
  defineFacet,
  defineTable,
  domainError,
  eq,
  int,
  forbidden,
  invalid,
  PluginError,
  ownerMethods,
  query,
  requireOwner,
  str,
  grantBy,
  isOwner,
  ungranted,
  type ConversationId,
  type ProjectId,
} from "@alex/app/v1";
import {
  canonicalHome,
  displayPath,
  followMissingFolders,
  isFolder,
  privateDirectory,
  withoutAbortSignal,
  type Context,
} from "@alex/app/v1/node";
import { ServerInfo, ProjectData } from "@alex/app/v1/server";
import type { RowOf } from "@earendil-works/chord";
import { StatusStore } from "../status/contract.ts";
import {
  WorktreeData,
  Worktrees,
  WORKTREES_OWNER,
  WORKTREES_WORKER,
  type Worktree,
  type WorktreeStatus,
} from "./contract.ts";
import * as git from "./git.ts";

/** One worktree per conversation, keyed by its ID. `removed` rows stay as tombstones for the conversation's page. */
const Rows = defineTable("worktrees", {
  version: 1,
  columns: {
    id: str<ConversationId>(),
    projectId: str<ProjectId>(),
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
/**
 * Conversations that work in another conversation's worktree (reviews), keyed by their own ID. A row outlives its
 * conversation's deletion: without a status or a lease, it holds nothing off.
 */
const Users = defineTable("worktree_users", {
  version: 1,
  columns: {
    conversation: str<ConversationId>(),
    /** The worktree's ID: the conversation that owns it. */
    worktree: str<ConversationId>(),
    createdAt: int(),
  },
  key: ["conversation"],
  indexes: { by_worktree: ["worktree"] },
});
type Row = RowOf<NonNullable<(typeof Rows)["~columns"]>>;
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
/** How long an admission holds off a removal when its worker never releases it. */
const LEASE_MS = 60_000;
const cwdOf = (row: Row) =>
  row.subdir ? join(row.path, row.subdir) : row.path;

export default defineFacet((host) => {
  host.serve(WorktreeData, (_, self) => {
    const info = self.get(ServerInfo, {}),
      projects = self.get(ProjectData, {}),
      statuses = self.get(StatusStore, {});
    const rows = self.table(Rows),
      users = self.table(Users);
    const listing = self.query(
      rows,
      query(Rows).orderBy((r) => r.createdAt, "desc"),
      10000,
    );
    const sharing = self.query(
      users,
      query(Users).orderBy((r) => r.conversation, "asc"),
      10000,
    );
    /** The worktree conversation `id` works in: its own, or the one it shares; itself when it has neither. */
    async function worktreeOf(id: ConversationId, ctx: Context) {
      if (await rows.get({ id }, ctx)) return id;
      return (await users.get({ conversation: id }, ctx))?.worktree ?? id;
    }
    const home = self.open(
      async () => canonicalHome(),
      () => {},
    );
    const missing = followMissingFolders(
      self,
      listing,
      () => info.missingFolderPollMs.value,
      (rows) => rows.filter((r) => r.state === "ready").map((r) => r.path),
    );
    const worktrees = self.derive([listing, missing], ([rows, missing]) =>
      rows
        .filter((r) => r.state !== "creating")
        .map((r) => toWorktree(r, home.value, missing[r.path] ?? false)),
    );
    /** The `<id>` folder that holds the worktree's checkout. */
    const holder = (id: string) => join(info.home.value, "worktrees", id);
    /** Removes the `<id>` folder once it is empty; one that still holds anything stays. */
    async function dropHolder(id: string) {
      await rmdir(holder(id)).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT")
          console.error(`worktrees: kept ${holder(id)} (${error.code})`);
      });
    }
    const pruned = (row: Row) =>
      git
        .prune(row.repo)
        .catch((error) => console.error("worktrees: prune failed", error));
    /** Mutations and admissions of one ID, one at a time. */
    const chains = new Map<string, Promise<unknown>>();
    function serial<T>(id: ConversationId, fn: () => Promise<T>): Promise<T> {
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
    /**
     * Admissions in progress, by worktree (a conversation's own ID when it has none): each lasts from its gate until
     * its input committed and the worker reported its status. A lease the worker never released (it crashed) lapses.
     */
    const leases = new Map<ConversationId, Map<string, number>>();
    /** Each lease in `leases`: the conversation that took it, and the worktree it is held under. */
    const leaseHolders = new Map<
      string,
      { conversation: ConversationId; holder: ConversationId }
    >();
    function leased(id: ConversationId) {
      const held = leases.get(id);
      if (!held) return false;
      const now = Date.now();
      for (const [lease, until] of held)
        if (until <= now) {
          held.delete(lease);
          leaseHolders.delete(lease);
        }
      if (!held.size) leases.delete(id);
      return held.size > 0;
    }
    /** Whether the worktree's conversation or a conversation sharing it works, or input to one is being admitted. */
    const busy = (id: ConversationId) => {
      const working = (conversation: ConversationId) =>
        !!statuses.statuses.value[conversation]?.working;
      return (
        working(id) ||
        sharing.value.some(
          (u) => u.worktree === id && working(u.conversation),
        ) ||
        leased(id)
      );
    };
    const busyError = () =>
      domainError(
        "worktree_busy",
        "The conversation is working. Stop it first.",
      );
    async function ready(id: ConversationId, ctx: Context) {
      const row = await rows.get({ id }, ctx);
      if (row?.state !== "ready")
        throw domainError("worktree_not_found", "Worktree not found");
      return row;
    }
    async function status(row: Row): Promise<WorktreeStatus> {
      if (!(await isFolder(row.path)))
        return {
          changes: 0,
          ignored: 0,
          uniqueCommits: await git.uniqueCommits(row.repo, row.branch),
          head: row.branch,
        };
      return {
        changes: await git.changes(row.path),
        ignored: await git.ignored(row.path),
        uniqueCommits: await git.uniqueCommits(row.repo, row.branch),
        head: await git.head(row.path),
      };
    }
    // A `creating` row means Alex stopped during a create. Only a folder that isn't there proves git made nothing:
    // then git's metadata is pruned and the row goes. Anything else is kept, `ready`, for the owner to decide in
    // Settings. The git branch always stays: that it exists doesn't prove Alex made it.
    self.onLive(async (ctx) => {
      // Shares of a worktree that a rollback deleted.
      const shares = await users.page(
        query(Users).orderBy((r) => r.conversation, "asc"),
        10000,
        ctx,
      );
      for (const user of shares.items)
        if (!(await rows.get({ id: user.worktree }, ctx)))
          await self.tx(
            (tx) => tx.delete(users, { conversation: user.conversation }),
            ctx,
          );
      const page = await rows.page(
        query(Rows)
          .where((r) => eq(r.state, "creating"))
          .orderBy((r) => r.id, "asc"),
        10000,
        ctx,
      );
      for (const row of page.items)
        try {
          if ((await git.probe(row.path)) === "absent") {
            await pruned(row);
            await dropHolder(row.id);
            await self.tx((tx) => tx.delete(rows, { id: row.id }), ctx);
          } else
            await self.tx(
              (tx) => tx.update(rows, { id: row.id }, { state: "ready" }),
              ctx,
            );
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
                created: false,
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
            removedAt: 0,
          };
          await self.tx((tx) => tx.put(rows, row), ctx);
          try {
            await privateDirectory(holder(id));
            await git.add(repo, row.path, branch, row.baseCommit);
          } catch (error) {
            await undoFailedAdd(row, ctx).catch((cleanup) =>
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
          return {
            worktree: toWorktree({ ...row, state: "ready" }, home.value, false),
            cwd: cwdOf(row),
            created: true,
          };
        }),
      rollback: ({ id }, call) =>
        serial(id, async () => {
          const ctx = withoutAbortSignal(call);
          const row = await rows.get({ id }, ctx);
          if (row?.state !== "ready") return null;
          try {
            // Only a checkout exactly as git made it goes: on its git branch, at its base, nothing changed or ignored.
            const kept =
              (await git.probe(row.path)) !== "worktree" ||
              (await git.branchCommit(row.repo, row.branch)) !==
                row.baseCommit ||
              (await status(row).then(
                (now) =>
                  now.head !== row.branch || now.changes > 0 || now.ignored > 0,
              ));
            if (kept) {
              console.error(`worktrees: kept ${id}; it isn't a fresh checkout`);
              return null;
            }
            await git.remove(row.repo, row.path, false);
            await pruned(row);
            await dropHolder(id);
            await git.deleteBranch(row.repo, row.branch);
            await self.tx((tx) => tx.delete(rows, { id }), ctx);
          } catch (error) {
            console.error(`worktrees: couldn't roll back ${id}`, error);
          }
          return null;
        }),
      share: async ({ worktree: parent, conversation }, call) => {
        const ctx = withoutAbortSignal(call);
        // The worktree the parent works in: its own, or the one it shares (a review of a review).
        const worktree = await worktreeOf(parent, ctx);
        return serial(worktree, async () => {
          const row = await rows.get({ id: worktree }, ctx);
          if (!row) return { shared: false };
          if (row.state !== "ready" || !(await isFolder(row.path)))
            throw domainError(
              "worktree_removed",
              "This conversation's worktree was removed.",
            );
          await self.tx(async (tx) => {
            const existing = await tx.get(users, { conversation });
            if (existing && existing.worktree !== worktree)
              throw invalid("args", "Conversation already shares a worktree");
            if (!existing)
              await tx.put(users, {
                conversation,
                worktree,
                createdAt: Date.now(),
              });
          }, ctx);
          return { shared: true };
        });
      },
      unshare: async ({ conversation }, call) => {
        await self.tx(
          (tx) => tx.delete(users, { conversation }),
          withoutAbortSignal(call),
        );
        return null;
      },
      status: async ({ id }, ctx) => status(await ready(id, ctx)),
      remove: ({ id, deleteBranch, confirmed }, call) =>
        serial(id, async () => {
          const ctx = withoutAbortSignal(call);
          const row = await ready(id, ctx);
          // Admissions run on this chain too: none starts until this removal ends, and a refused one sees the tombstone.
          if (busy(id)) throw busyError();
          const present = await git.probe(row.path);
          if (present === "unknown")
            throw domainError(
              "worktree_failed",
              `${row.path} isn't the worktree's checkout any more. Remove it by hand.`,
            );
          const now = await status(row);
          if (now.head !== row.branch)
            throw domainError(
              "worktree_moved",
              `The worktree is ${now.head === null ? "on a detached HEAD" : `on git branch "${now.head}"`}, not "${row.branch}". Switch it back to "${row.branch}", or keep its commits on a branch, before you remove it.`,
              now,
            );
          if (
            now.changes > confirmed.changes ||
            now.ignored > confirmed.ignored ||
            (deleteBranch && now.uniqueCommits > confirmed.uniqueCommits)
          )
            throw domainError(
              "worktree_changed",
              "The worktree changed since you looked",
              now,
            );
          // Git's reads took time: a run reported meanwhile still stops this.
          if (busy(id)) throw busyError();
          if (present === "worktree")
            await git.remove(row.repo, row.path, now.changes > 0);
          await pruned(row);
          await dropHolder(id);
          // The checkout is gone: the tombstone is written before the optional git branch cleanup.
          await self.tx(
            (tx) =>
              tx.update(
                rows,
                { id },
                { state: "removed", removedAt: Date.now() },
              ),
            ctx,
          );
          if (!deleteBranch || !(await git.branchExists(row.repo, row.branch)))
            return { branchDeleted: false };
          try {
            await git.deleteBranch(row.repo, row.branch);
            return { branchDeleted: true };
          } catch (error) {
            return {
              branchDeleted: false,
              branchKept: `Worktree removed. Git branch "${row.branch}" was kept: ${error instanceof Error ? error.message : String(error)}`,
            };
          }
        }),
      admit: async ({ id }, ctx) => {
        const holder = await worktreeOf(id, ctx);
        return serial(holder, async () => {
          const row = await rows.get({ id: holder }, ctx);
          if (row && (row.state !== "ready" || !(await isFolder(row.path))))
            throw domainError(
              "worktree_removed",
              "This conversation's worktree was removed. Start a new conversation.",
            );
          const lease = randomUUID();
          const held = leases.get(holder) ?? new Map<string, number>();
          leases.set(holder, held.set(lease, Date.now() + LEASE_MS));
          leaseHolders.set(lease, { conversation: id, holder });
          return { lease };
        });
      },
      endAdmission: async ({ id, lease }) => {
        // Only the conversation that took a lease ends it.
        const taken = leaseHolders.get(lease);
        if (taken?.conversation !== id) return null;
        leaseHolders.delete(lease);
        leases.get(taken.holder)?.delete(lease);
        leased(taken.holder);
        return null;
      },
    };
    /** Undoes a create whose `git worktree add` failed. The git branch didn't exist when this call began. */
    async function undoFailedAdd(row: Row, ctx: Context) {
      const present = await git.probe(row.path).catch(() => "unknown" as const);
      if (present === "unknown") {
        // Something is there that git can't account for: kept, for the owner.
        await self.tx(
          (tx) => tx.update(rows, { id: row.id }, { state: "ready" }),
          ctx,
        );
        return;
      }
      if (present === "worktree") await git.remove(row.repo, row.path, true);
      await pruned(row);
      await dropHolder(row.id);
      if ((await git.branchCommit(row.repo, row.branch)) === row.baseCommit)
        await git.deleteBranch(row.repo, row.branch);
      await self.tx((tx) => tx.delete(rows, { id: row.id }), ctx);
    }
  });
  host.serve(
    Worktrees,
    (_, principal, _admitted, self) => {
      const data = self.get(WorktreeData, {});
      if (principal.kind === "worker")
        return {
          ...ungranted(WORKTREES_OWNER),
          admit: (_input, ctx) => {
            const caller = ctx.principal;
            if (caller?.kind !== "worker") throw forbidden("Worker required");
            return data.admit({ id: caller.conversation }, ctx);
          },
          endAdmission: ({ lease }, ctx) => {
            const caller = ctx.principal;
            if (caller?.kind !== "worker") throw forbidden("Worker required");
            return data.endAdmission({ id: caller.conversation, lease }, ctx);
          },
        };
      requireOwner(principal);
      const worktrees = data.worktrees;
      return {
        ...ungranted(WORKTREES_WORKER),
        worktrees: () => worktrees,
        ...ownerMethods(data, ["status", "remove"]),
      };
    },
    {
      admit: grantBy((p) =>
        isOwner(p) ? ["owner"] : p.kind === "worker" ? ["worker"] : [],
      ),
    },
  );
});
