import {
  defineFacet,
  defineTable,
  str,
  int,
  bool,
  json,
  query,
  requireOwner,
  ownerMethods,
  domainError,
  forbidden,
  inVariant,
  compile,
  Conversation as ConversationHost,
} from "@alex/app/v1";
import {
  uuidv7,
  join,
  privateDirectory,
  conversationDirectory,
  readdir,
  rm,
  withoutAbortSignal,
  stat,
} from "@alex/app/v1/node";
import { ServerInfo, ConversationWorkers } from "@alex/app/v1/server";
import { Chat, modelSchema } from "../chat/contract.ts";
import { ProjectData } from "../projects/contract.ts";
import { Catalog, Conversations, catalogSchema } from "./contract.ts";
const catalogCheck = compile(catalogSchema);
const Rows = defineTable("conversations", {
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
export default defineFacet((host) => {
  host.serve(Catalog, (_, self) => {
    const info = self.get(ServerInfo, {}),
      projects = self.get(ProjectData, {});
    const registry = self.registry(ConversationWorkers);
    const workers = () => {
      const w = registry.value.get("default");
      if (!w) throw new Error("Workers unavailable");
      return w;
    };
    const rows = self.table(Rows);
    const ordered = query(Rows).orderBy((r) => r.updatedAt, "desc");
    const list = self.query(rows, ordered, 500);
    const decode = (row: (typeof list.value)[number]) => {
      const value = { ...row, projectId: row.projectId || null };
      if (!catalogCheck.check(value))
        throw new Error("Invalid stored catalog row");
      return value;
    };
    async function row(id: string, ctx: Parameters<typeof rows.get>[1]) {
      const value = await rows.get({ id }, ctx);
      if (!value)
        throw domainError("conversation_not_found", "Conversation not found");
      return decode(value);
    }
    async function remove(id: string, ctx: Parameters<typeof rows.get>[1]) {
      const value = await row(id, ctx);
      await self.tx((tx) => tx.delete(rows, { id }), ctx);
      await workers().workers.stop(ConversationHost({ id }), ctx);
      await rm(conversationDirectory(info.home.value, id), {
        recursive: true,
        force: true,
      });
      if (value.scratch)
        await rm(join(info.home.value, "scratch", id), {
          recursive: true,
          force: true,
        });
    }
    self.onLive(async (ctx) => {
      const dir = join(info.home.value, "workers/conversation");
      const entries = await readdir(dir).catch(() => []);
      for (const id of entries)
        if (!(await rows.get({ id }, ctx)))
          await rm(join(dir, id), { recursive: true, force: true });
    });
    return {
      list: self.derive([list], ([values]) => values.map(decode)),
      row: ({ id }, ctx) => row(id, ctx),
      create: async (input, ctx) => {
        const id = input.id ?? uuidv7(),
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
        const content =
          typeof input.content === "string"
            ? input.content
            : input.content
                .flatMap((p) => (p.type === "text" ? [p.text] : []))
                .join("\n");
        await self.tx(async (tx) => {
          if (await tx.get(rows, { id }))
            throw domainError(
              "conversation_busy",
              "Conversation already exists",
            );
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
          });
        }, ctx);
        try {
          if (!input.projectId) await privateDirectory(cwd);
          const chat = inVariant(
            await ctx.get(Chat, { conversation: id }),
            "owner",
          );
          if (!chat) throw new Error("Chat unavailable");
          await chat.send(
            {
              content: input.content,
              requestId: input.requestId,
              whenBusy: "steer",
            },
            withoutAbortSignal(ctx),
          );
        } catch (error) {
          await remove(id, withoutAbortSignal(ctx));
          throw error;
        }
        return { conversationId: id };
      },
      rename: async ({ id, title }, ctx) => {
        const chat = inVariant(
          await ctx.get(Chat, { conversation: id }),
          "owner",
        );
        if (!chat) throw new Error("Chat unavailable");
        await chat.configure({ title }, ctx);
        return null;
      },
      settle: async ({ id, settled }, ctx) => {
        const chat = inVariant(
          await ctx.get(Chat, { conversation: id }),
          "owner",
        );
        if (!chat) throw new Error("Chat unavailable");
        await chat.configure({ settled }, ctx);
        return null;
      },
      delete: async ({ id }, ctx) => {
        await remove(id, ctx);
        return null;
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
      report: async (input, ctx) => {
        if (ctx.principal?.kind !== "server")
          throw forbidden("Server data object only");
        if (workers().generation(input.id) !== input.generation) return null;
        const { id, generation: _generation, ...change } = input;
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
          report: async (input, ctx) => {
            if (
              ctx.principal?.kind !== "worker" ||
              ctx.principal.conversation !== input.id ||
              ctx.principal.generation !== input.generation
            )
              throw forbidden("Worker report required");
            return data.report(input, ctx);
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
          "delete",
          "retryWorker",
          "page",
        ]),
      },
    };
  });
});
