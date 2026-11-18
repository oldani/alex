import {
  defineFacet,
  defineTable,
  evolveTable,
  str,
  int,
  bool,
  json,
  query,
  eq,
  requireOwner,
  ownerMethods,
  domainError,
  forbidden,
  invalid,
  inVariant,
  compile,
  modelSchema,
  textOf,
  type Ctx,
} from "@alex/app/v1";
import type { Context } from "@earendil-works/chord/context";
/** How long a worker start waits for its conversation's row (a create beside the hold). */
const ROW_WAIT_MS = 10_000;
import {
  join,
  privateDirectory,
  conversationDirectory,
  readdir,
  rm,
  withoutAbortSignal,
  stat,
} from "@alex/app/v1/node";
import { ServerInfo, ConversationWorkers } from "@alex/app/v1/server";
import { Chat } from "../chat/contract.ts";
import { ProjectData } from "../projects/contract.ts";
import { SearchIndex } from "../search/contract.ts";
import { StatusStore } from "../status/contract.ts";
import {
  Catalog,
  Conversations,
  catalogSchema,
  type CreateInput,
} from "./contract.ts";
const catalogCheck = compile(catalogSchema);
const RowsV1 = defineTable("conversations", {
  version: 1,
  columns: {
    id: str(),
    title: str(),
    titleSource: str(),
    projectId: str(),
    cwd: str(),
    scratch: bool(),
    model: json(modelSchema, { version: 1 }),
    thinking: str(),
    settled: bool(),
    createdAt: int(),
    updatedAt: int(),
    lastAnswer: int(),
    readThrough: int(),
  },
  key: ["id"],
  indexes: { by_updated: ["updatedAt"] },
});
/** Version 2 keeps the create's request ID: a retried create answers its row. */
const Rows = evolveTable(RowsV1, (t) =>
  t.add("requestId", str({ default: "" })),
);
export default defineFacet((host) => {
  host.serve(Catalog, (_, self) => {
    const info = self.get(ServerInfo, {}),
      projects = self.get(ProjectData, {}),
      // Deleting forgets its hits. The index reaches this catalog only per use (its rebuild), never declared.
      search = self.get(SearchIndex, {}),
      status = self.get(StatusStore, {});
    const registry = self.registry(ConversationWorkers);
    const workers = () => {
      const w = registry.value.get("default");
      if (!w) throw new Error("Workers unavailable");
      return w;
    };
    const rows = self.table(Rows);
    const ordered = query(Rows).orderBy((r) => r.updatedAt, "desc");
    const list = self.query(rows, ordered, 500);
    const settled = query(Rows)
      .where((r) => eq(r.settled, true))
      .orderBy((r) => r.id, "asc");
    const decode = (row: (typeof list.value)[number]) => {
      const { requestId: _request, ...rest } = row;
      const value = { ...rest, projectId: row.projectId || null };
      if (!catalogCheck.check(value))
        throw new Error("Invalid stored catalog row");
      return value;
    };
    async function row(id: string, ctx: Context) {
      const value = await rows.get({ id }, ctx);
      if (!value)
        throw domainError("conversation_not_found", "Conversation not found");
      return decode(value);
    }
    async function removeData(id: string, scratch: boolean, ctx: Context) {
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
    async function chat(id: string, ctx: Ctx) {
      const chat = inVariant(
        await ctx.get(Chat, { conversation: id }),
        "owner",
      );
      if (!chat) throw new Error("Chat unavailable");
      return chat;
    }
    /** Starts waiting for a row of this ID; `added` resolves them once a create commits it. */
    const awaited = new Map<string, Set<() => void>>();
    const added = (id: string) => {
      for (const resolve of awaited.get(id) ?? []) resolve();
      awaited.delete(id);
    };
    /** Waits up to `ROW_WAIT_MS` for row `id` to be added (by a create beside a page's early hold). */
    async function rowAdded(id: string, ctx: Ctx) {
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
    /** Creates conversation `input.id`, or answers a retry of the same request. */
    async function createOnce(input: CreateInput, ctx: Ctx) {
      const { id } = input,
        home = info.home.value;
      let cwd = join(home, "scratch", id);
      if (input.projectId) {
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
        cwd = project.path;
      }
      const content = textOf(input.content);
      const fresh = await self.tx(async (tx) => {
        const existing = await tx.get(rows, { id });
        if (existing) {
          // A retry after a lost answer: the first create's send is idempotent by its request ID.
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
      if (fresh) added(id);
      else {
        const { submissionId } = await (await chat(id, ctx)).send(
          {
            content: input.content,
            requestId: input.requestId,
            whenBusy: "steer",
          },
          withoutAbortSignal(ctx),
        );
        return { conversationId: id, submissionId };
      }
      try {
        if (!input.projectId) await privateDirectory(cwd);
        // A page's early hold may have given up waiting for this row: start its worker again.
        if (
          workers().workers.state.value[`conversation|${id}`]?.status ===
          "failed"
        )
          await workers().retry(id, ctx);
        const { submissionId } = await (await chat(id, ctx)).send(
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
        await self.tx((tx) => tx.delete(rows, { id }), cleanup);
        await removeData(id, !input.projectId, cleanup);
        throw error;
      }
    }
    const creating = new Map<
      string,
      { requestId: string; result: ReturnType<typeof createOnce> }
    >();
    self.onLive(async (ctx) => {
      const dir = join(info.home.value, "workers/conversation");
      const entries = await readdir(dir).catch(() => []);
      for (const id of entries)
        if (!(await rows.get({ id }, ctx)))
          await rm(join(dir, id), { recursive: true, force: true });
    });
    return {
      list: self.derive([list], ([values]) => values.map(decode)),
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
        const ctx = withoutAbortSignal(call);
        const ids: string[] = [];
        let after: string | undefined;
        do {
          const page = await rows.page(
            settled,
            500,
            ctx,
            after ? { after } : {},
          );
          for (const { id } of page.items)
            if (!status.statuses.value[id]?.working) ids.push(id);
          after = page.next;
        } while (after);

        let deleted = 0;
        for (const id of ids) {
          const removed = await self.tx(async (tx) => {
            const value = await tx.get(rows, { id });
            // A conversation may have been reopened or started since the scan.
            if (!value?.settled || status.statuses.value[id]?.working) return;
            await tx.delete(rows, { id });
            return value;
          }, ctx);
          if (!removed) continue;
          await removeData(id, removed.scratch, ctx);
          deleted++;
        }
        return { deleted };
      },
      retryWorker: async ({ id }, ctx) => {
        await row(id, ctx);
        await workers().retry(id, ctx);
        return null;
      },
      page: async ({ after }, ctx) => {
        const page = await rows.page(ordered, 500, ctx, after ? { after } : {});
        return {
          items: page.items.map(decode),
          ...(page.next ? { next: page.next } : {}),
        };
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
  host.serve(Conversations, (_, principal, self) => {
    const data = self.get(Catalog, {});
    if (principal.kind === "worker")
      return {
        variant: "worker",
        members: {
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
        },
      };
    requireOwner(principal);
    return {
      variant: "owner",
      members: {
        list: data.list,
        ...ownerMethods(data, [
          "create",
          "rename",
          "settle",
          "deleteSettled",
          "markRead",
          "retryWorker",
          "get",
          "page",
        ]),
      },
    };
  });
});
