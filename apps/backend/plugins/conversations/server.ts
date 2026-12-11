import { readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import {
  defineFacet,
  query,
  eq,
  inArray,
  requireOwner,
  ownerMethods,
  ownerOnly,
  domainError,
  PluginError,
  forbidden,
  invalid,
  grantBy,
  isOwner,
  notGranted,
  ungranted,
  compile,
  textOf,
  type Ctx,
  type ConversationId,
  type ProjectId,
} from "@alex/app/v1";
import type { Context } from "@earendil-works/chord/context";
import {
  privateDirectory,
  conversationDirectory,
  withoutAbortSignal,
} from "@alex/app/v1/node";
import { ServerInfo, workersOf, ProjectData } from "@alex/app/v1/server";
import { Chat } from "../chat/contract.ts";
import { SearchIndex } from "../search/contract.ts";
import { StatusStore } from "../status/contract.ts";
import { WorktreeData } from "../worktrees/contract.ts";
import {
  Catalog,
  Conversations,
  CONVERSATIONS_OWNER,
  ConversationListView,
  ConversationRow,
  catalogSchema,
  projectsSchema,
  type CreateInput,
} from "./contract.ts";
import { Rows } from "./storage.ts";
/** How long a worker start waits for its conversation's row (a create beside the hold). */
const ROW_WAIT_MS = 10_000;
const catalogCheck = compile(catalogSchema);
const checkProjects = compile(projectsSchema);
const SIDEBAR_PAGE_SIZE = 50;
/** Refusals a send gives before it admits anything, so the conversation never ran. */
const refusedBeforeAdmission = (error: unknown) =>
  error instanceof PluginError && error.code === "model_unavailable";
/** Takes back one thing a create made, given why the create failed. */
type Undo = (cleanup: Context, error: unknown) => Promise<unknown>;
const none: Undo = async () => null;
export default defineFacet((host) => {
  host.serve(Catalog, (_, self) => {
    const info = self.get(ServerInfo, {}),
      projects = self.get(ProjectData, {}),
      // Deleting forgets its hits. The index reaches this catalog only per use (its rebuild), never declared.
      search = self.get(SearchIndex, {}),
      worktrees = self.get(WorktreeData, {}),
      status = self.get(StatusStore, {});
    const workers = workersOf(self);
    const rows = self.table(Rows);
    // Walk by_updated newest first; Chord appends the row ID to break timestamp ties.
    const ordered = query(Rows).orderBy((r) => r.updatedAt, "desc");
    const inProjects = (projects: readonly (ProjectId | null)[]) =>
      ordered.where((r) =>
        inArray(
          r.projectId,
          projects.map((id) => id ?? ""),
        ),
      );
    const settled = query(Rows)
      .where((r) => eq(r.settled, true))
      .orderBy((r) => r.id, "asc");
    const decode = (row: NonNullable<Awaited<ReturnType<typeof rows.get>>>) => {
      const { requestId: _request, ...rest } = row;
      const value = { ...rest, projectId: row.projectId || null };
      if (!catalogCheck.check(value))
        throw new Error("Invalid stored catalog row");
      return value;
    };
    async function row(id: ConversationId, ctx: Context) {
      const value = await rows.get({ id }, ctx);
      if (!value)
        throw domainError("conversation_not_found", "Conversation not found");
      return decode(value);
    }
    /** Removes a conversation's data and scratch folder. Its worktree stays: only the owner removes one, in Settings. */
    async function removeData(
      id: ConversationId,
      scratch: boolean,
      ctx: Context,
    ) {
      await workers().forget(id, ctx);
      await search.forget({ conversation: id }, ctx);
      await rm(conversationDirectory(info.home.value, id), {
        recursive: true,
        force: true,
      });
      if (scratch)
        await rm(join(info.home.value, "scratch", id), {
          recursive: true,
          force: true,
        });
    }
    async function chat(id: ConversationId, ctx: Ctx) {
      return await ctx.get(Chat, { conversation: id });
    }
    /** Starts waiting for a row of this ID; `added` resolves them once a create commits it. */
    const awaited = new Map<ConversationId, Set<() => void>>();
    const added = (id: ConversationId) => {
      for (const resolve of awaited.get(id) ?? []) resolve();
      awaited.delete(id);
    };
    /** Waits up to `ROW_WAIT_MS` for row `id` to be added (by a create beside a page's early hold). */
    async function rowAdded(id: ConversationId, ctx: Ctx) {
      let resolve: () => void = () => {};
      const done = new Promise<void>((yes) => {
        resolve = yes;
      });
      const waiting = awaited.get(id) ?? new Set();
      awaited.set(id, waiting.add(resolve));
      const timer = setTimeout(resolve, ROW_WAIT_MS);
      ctx.abortSignal?.addEventListener("abort", resolve, { once: true });
      // Added between the caller's read and this registration.
      if (await rows.get({ id }, ctx)) resolve();
      await done;
      clearTimeout(timer);
      waiting.delete(resolve);
      if (!waiting.size && awaited.get(id) === waiting) awaited.delete(id);
    }
    /** Answers a retry of the create that made row `id`: the first create's send is idempotent by its request ID. */
    async function retried(input: CreateInput, ctx: Ctx) {
      const { submissionId } = await (
        await chat(input.id, ctx)
      ).send(
        {
          content: input.content,
          requestId: input.requestId,
          whenBusy: "steer",
        },
        withoutAbortSignal(ctx),
      );
      return { conversationId: input.id, submissionId };
    }
    /** Where `input.id` works: a shared checkout, the project's checkout or a new worktree in it, or scratch. */
    async function folderOf(
      input: CreateInput,
      ctx: Ctx,
    ): Promise<{ cwd: string; undo: Undo }> {
      const { id } = input;
      if (input.checkout) {
        const parent = await rows.get({ id: input.checkout.conversation }, ctx);
        if (!parent)
          throw domainError("conversation_not_found", "Conversation not found");
        // A scratch folder goes with its conversation: no other conversation may work in it.
        if (parent.scratch)
          throw invalid(
            "args",
            "A scratch conversation's folder can't be shared",
          );
        if (parent.projectId !== (input.projectId ?? ""))
          throw invalid("args", "The checkout belongs to another project");
        if (!(await stat(parent.cwd).catch(() => undefined))?.isDirectory())
          throw domainError(
            "project_missing",
            "The conversation's folder is missing",
          );
        const { shared } = await worktrees.share(
          { worktree: parent.id, conversation: id },
          withoutAbortSignal(ctx),
        );
        // Only a share this call made may be taken back.
        const unshare: Undo = (cleanup) =>
          worktrees.unshare({ conversation: id }, cleanup);
        return { cwd: parent.cwd, undo: shared ? unshare : none };
      }
      if (!input.projectId)
        return { cwd: join(info.home.value, "scratch", id), undo: none };
      const project = projects.projects.value.find(
        (p) => p.id === input.projectId,
      );
      if (
        !project ||
        !(await stat(project.path).catch(() => undefined))?.isDirectory()
      )
        throw domainError(
          "project_missing",
          "Choose an existing project folder",
        );
      if (!input.worktree) return { cwd: project.path, undo: none };
      const { cwd, created } = await worktrees.create(
        { id, projectId: input.projectId, worktree: input.worktree },
        withoutAbortSignal(ctx),
      );
      // Only a worktree this call made may be taken back; the worktrees plugin also keeps any checkout that isn't fresh.
      const rollback: Undo = (cleanup) => worktrees.rollback({ id }, cleanup);
      return { cwd, undo: created ? rollback : none };
    }
    /** Creates conversation `input.id`, or answers a retry of the same request. */
    async function createOnce(input: CreateInput, ctx: Ctx) {
      const { id } = input;
      const existing = await rows.get({ id }, ctx);
      if (existing) {
        if (existing.requestId !== input.requestId)
          throw invalid("args", "Conversation ID already in use");
        return retried(input, ctx);
      }
      if (input.worktree && !input.projectId)
        throw invalid("args", "A worktree needs a project");
      if (input.worktree && input.checkout)
        throw invalid("args", "Choose a new worktree or a checkout, not both");
      const { cwd, undo: undoFolder } = await folderOf(input, ctx);
      const undo = [undoFolder]; // Run newest first when the create fails.
      const content = textOf(input.content);
      // The row shows as working from its commit until the send answers, when the worker has reported itself.
      await status.starting({ conversation: id, starting: true }, ctx);
      try {
        const fresh = await self.tx(async (tx) => {
          const existing = await tx.get(rows, { id });
          if (existing) {
            if (existing.requestId !== input.requestId)
              throw invalid("args", "Conversation ID already in use");
            return false;
          }
          await tx.put(rows, {
            id,
            title:
              content.trim().split("\n")[0]?.slice(0, 80) || "New conversation",
            titleSource: "auto",
            projectId: input.projectId ?? "",
            cwd,
            scratch: !input.projectId,
            model: input.model,
            thinking: input.thinking,
            settled: false,
            createdAt: Date.now(),
            updatedAt: Date.now(),
            lastAnswer: 0,
            readThrough: 0,
            requestId: input.requestId,
          });
          return true;
        }, ctx);
        if (!fresh) return retried(input, ctx);
        added(id);
        undo.push(async (cleanup) => {
          await self.tx((tx) => tx.delete(rows, { id }), cleanup);
          await removeData(id, !input.projectId, cleanup);
        });
        if (!input.projectId) await privateDirectory(cwd);
        // A page's early hold may have given up waiting for this row: start its worker again.
        if (
          workers().workers.state.value[`conversation|${id}`]?.status ===
          "failed"
        )
          await workers().retry(id, ctx);
        const target = await chat(id, ctx);
        // Once the send is under way, a failure can come after the input was admitted (a status report that failed),
        // so only a refusal that comes before admission still proves no work happened. An ambiguous failure keeps the
        // worktree: it shows in Settings as **Conversation deleted**.
        undo[0] = async (cleanup, error) => {
          if (refusedBeforeAdmission(error)) await undoFolder(cleanup, error);
        };
        const { submissionId } = await target.send(
          {
            content: input.content,
            requestId: input.requestId,
            whenBusy: "steer",
          },
          withoutAbortSignal(ctx),
        );
        return { conversationId: id, submissionId };
      } catch (error) {
        const cleanup = withoutAbortSignal(ctx);
        for (const step of undo.reverse()) await step(cleanup, error);
        throw error;
      } finally {
        await status.starting(
          { conversation: id, starting: false },
          withoutAbortSignal(ctx),
        );
      }
    }
    const creating = new Map<
      string,
      { requestId: string; result: ReturnType<typeof createOnce> }
    >();
    // Folders whose row is gone: a delete that failed after removing its row. Worktrees stay; only the owner removes one.
    self.onLive(async (ctx) => {
      const home = info.home.value;
      for (const dir of [
        join(home, "workers/conversation"),
        join(home, "scratch"),
      ])
        for (const name of await readdir(dir).catch(() => []))
          // A folder per conversation, named by its ID.
          if (!(await rows.get({ id: name as ConversationId }, ctx)))
            await rm(join(dir, name), { recursive: true, force: true });
    });
    return {
      rows: self.queries(
        rows,
        { map: decode },
        {
          recent: ({ projects }) =>
            projects.length ? inProjects(projects) : ordered,
          one: ({ id }) => query(Rows).where((r) => eq(r.id, id)),
        },
      ),
      summaries: self.queries(
        rows,
        {
          reads: ["id", "title", "projectId"],
          map: ({ id, title, projectId }) => ({
            id,
            title,
            projectId: projectId || null,
          }),
        },
        {
          recent: ({ projects }) => (projects ? inProjects(projects) : ordered),
        },
      ),
      meta: async ({ id }, ctx) => {
        let value = await rows.get({ id }, ctx);
        // A page holds a client-chosen ID beside its create: an absent row is waited for, briefly.
        if (!value) {
          await rowAdded(id, ctx);
          value = await rows.get({ id }, ctx);
        }
        if (!value)
          throw domainError("conversation_deleted", "Conversation deleted");
        const {
          id: _id,
          createdAt: _created,
          updatedAt: _updated,
          lastAnswer: _answer,
          readThrough: _read,
          ...meta
        } = decode(value);
        return meta;
      },
      get: ({ id }, ctx) => row(id, ctx),
      owns: async ({ id, requestId }, ctx) =>
        (await rows.get({ id }, ctx))?.requestId === requestId,
      create: async (input, ctx) => {
        // Overlapping creates of one ID: the same request shares the first's outcome, another is refused.
        const running = creating.get(input.id);
        if (running) {
          if (running.requestId !== input.requestId)
            throw invalid("args", "Conversation ID already in use");
          return running.result;
        }
        const result = createOnce(input, ctx);
        creating.set(input.id, { requestId: input.requestId, result });
        try {
          return await result;
        } finally {
          creating.delete(input.id);
        }
      },
      rename: async ({ id, title }, ctx) => {
        await (await chat(id, ctx)).configure({ title }, ctx);
        return null;
      },
      settle: async ({ id, settled }, ctx) => {
        await (await chat(id, ctx)).configure({ settled }, ctx);
        return null;
      },
      markRead: async ({ id, through }, ctx) => {
        await self.tx(async (tx) => {
          const existing = await tx.get(rows, { id });
          if (!existing)
            throw domainError(
              "conversation_not_found",
              "Conversation not found",
            );
          if (through > existing.readThrough)
            await tx.update(rows, { id }, { readThrough: through });
        }, ctx);
        return null;
      },
      deleteSettled: async (_, call) => {
        // Runs to the end even if the page goes away. Settling requires an idle conversation, and a send reopens it.
        const ctx = withoutAbortSignal(call);
        let deleted = 0,
          failure: unknown,
          after: string | undefined;
        do {
          // Keyset pages by ID: deleting rows already read leaves the cursor valid.
          const page = await rows.page(
            settled,
            500,
            ctx,
            after ? { after } : {},
          );
          for (const { id } of page.items) {
            // Reopened since the page was read: kept.
            const removed = await self.tx(async (tx) => {
              const value = await tx.get(rows, { id });
              if (value?.settled) await tx.delete(rows, { id });
              return value?.settled ? value : undefined;
            }, ctx);
            if (!removed) continue;
            deleted++;
            // The row is gone either way; what a failure leaves behind, the next start sweeps. A worktree stays.
            await removeData(id, removed.scratch, ctx).catch((error) => {
              failure ??= error;
            });
          }
          after = page.next;
        } while (after);
        if (failure) throw failure;
        return { deleted };
      },
      retryWorker: async ({ id }, ctx) => {
        await row(id, ctx);
        await workers().retry(id, ctx);
        return null;
      },
      report: async ({ id, generation, change }, ctx) => {
        if (ctx.principal?.kind !== "server")
          throw forbidden("Server data object only");
        if (workers().generation(id) !== generation) return null;
        await self.tx(async (tx) => {
          const existing = await tx.get(rows, { id });
          if (!existing) return;
          if (
            change.lastAnswer !== undefined &&
            change.lastAnswer <= existing.lastAnswer
          ) {
            const {
              updatedAt: _updated,
              lastAnswer: _answer,
              ...metadata
            } = change;
            if (Object.keys(metadata).length)
              await tx.update(rows, { id }, metadata);
          } else await tx.update(rows, { id }, change);
        }, ctx);
        return null;
      },
    };
  });
  host.serve(
    Conversations,
    (_, principal, _admitted, self) => {
      const data = self.get(Catalog, {});
      if (principal.kind === "worker")
        return {
          ...ungranted(CONVERSATIONS_OWNER),
          report: (change, ctx) => {
            const caller = ctx.principal;
            if (caller?.kind !== "worker") throw forbidden("Worker required");
            return data.report(
              {
                id: caller.conversation,
                generation: caller.generation,
                change,
              },
              ctx,
            );
          },
        };
      requireOwner(principal);
      return {
        report: notGranted,
        ...ownerMethods(data, CONVERSATIONS_OWNER),
      };
    },
    {
      admit: grantBy((p) =>
        isOwner(p) ? ["owner"] : p.kind === "worker" ? ["worker"] : [],
      ),
    },
  );
  host.serve(
    ConversationListView,
    ({ scope }, principal, self) => {
      requireOwner(principal);
      let projects: unknown;
      try {
        projects = JSON.parse(scope);
      } catch {
        throw invalid("args", "Invalid project scope");
      }
      if (!checkProjects.check(projects))
        throw invalid("args", "Invalid project scope");
      const data = self.get(Catalog, {});
      const list = self.list("recent", [[data.rows.recent, { projects }]], {
        first: SIDEBAR_PAGE_SIZE,
      });
      return {
        list: list.value,
        loadOlder: ownerOnly((ctx) => list.more(ctx)),
      };
    },
    { linger: 30_000 },
  );
  host.serve(ConversationRow, ({ id }, principal, self) => {
    requireOwner(principal);
    const data = self.get(Catalog, {});
    const matching = self.liveQuery(data.rows.one, { id }, { first: 1 });
    return {
      row: self.derive([matching], ([{ rows }]) => rows[0] ?? null),
    };
  });
});
