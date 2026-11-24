import { createHash } from "node:crypto";
import {
  defineFacet,
  domainError,
  eq,
  forbidden,
  inVariant,
  invalid,
  ownerMethods,
  PluginError,
  query,
  requireOwner,
  type Ctx,
} from "@alex/app/v1";
import { withoutAbortSignal, type Context } from "@alex/app/v1/node";
import { Chat } from "../chat/contract.ts";
import { Catalog } from "../conversations/contract.ts";
import {
  ConversationReview,
  ConversationReviews,
  ReviewData,
  Reviews,
  type Review,
  type ReviewTarget,
} from "./contract.ts";
import { checkTarget, resolveTarget } from "./git.ts";
import { reportMessage, reviewMessage } from "./prompt.ts";
import { ReviewRows } from "./storage.ts";

const missing = (error: unknown) =>
  error instanceof PluginError && error.code === "conversation_not_found";

export default defineFacet((host) => {
  host.serve(ReviewData, (_, self) => {
    const rows = self.table(ReviewRows);
    const catalog = self.get(Catalog, {});
    const decode = (row: {
      id: string;
      parent: string;
      target: ReviewTarget;
      reports: number;
      createdAt: number;
    }): Review => ({
      id: row.id,
      parent: row.parent,
      target: row.target,
      reports: row.reports,
      createdAt: row.createdAt,
    });
    /** Whether conversation `id` still has its catalog row. */
    const exists = (id: string, ctx: Context) =>
      catalog.get({ id }, ctx).then(
        () => true,
        (error) => {
          if (missing(error)) return false;
          throw error;
        },
      );
    async function chat(id: string, ctx: Ctx) {
      const chat = inVariant(
        await ctx.get(Chat, { conversation: id }),
        "owner",
      );
      if (!chat) throw new Error("Chat unavailable");
      return chat;
    }
    // Reviews whose conversation is gone: a delete, or a start that failed.
    self.onLive(async (ctx) => {
      const page = await rows.page(
        query(ReviewRows).orderBy((r) => r.id, "asc"),
        10000,
        ctx,
      );
      for (const row of page.items)
        if (!(await exists(row.id, ctx).catch(() => true)))
          await self.tx((tx) => tx.delete(rows, { id: row.id }), ctx);
    });
    return {
      prepare: async ({ parent, target, instructions, autoReport }, ctx) => {
        const { cwd } = await catalog.get({ id: parent }, ctx);
        const resolved = await resolveTarget(cwd, target);
        return {
          target: resolved,
          content: reviewMessage(resolved, instructions, autoReport),
        };
      },
      start: async (input, ctx) => {
        const parent = await catalog.get({ id: input.parent }, ctx);
        const existing = await rows.get({ id: input.id }, ctx);
        if (existing && existing.requestId !== input.requestId)
          throw invalid("args", "Conversation ID already in use");
        if (!existing) {
          await checkTarget(parent.cwd, input.target);
          // Written before the conversation exists, so its worker finds it on its first activation.
          await self.tx(async (tx) => {
            const again = await tx.get(rows, { id: input.id });
            if (again && again.requestId !== input.requestId)
              throw invalid("args", "Conversation ID already in use");
            if (!again)
              await tx.put(rows, {
                id: input.id,
                parent: input.parent,
                requestId: input.requestId,
                target: input.target,
                reports: 0,
                createdAt: Date.now(),
              });
          }, ctx);
        }
        try {
          return await catalog.create(
            {
              id: input.id,
              projectId: parent.projectId,
              model: input.model,
              thinking: input.thinking,
              content: input.content,
              requestId: input.requestId,
              checkout: { conversation: input.parent },
            },
            ctx,
          );
        } catch (error) {
          // A failed create removes its own row: without it, this review never started.
          const cleanup = withoutAbortSignal(ctx);
          if (!(await exists(input.id, cleanup).catch(() => true)))
            await self.tx((tx) => tx.delete(rows, { id: input.id }), cleanup);
          throw error;
        }
      },
      mine: async ({ conversation }, ctx) => {
        const row = await rows.get({ id: conversation }, ctx);
        return row ? decode(row) : null;
      },
      report: async ({ conversation, callId, report }, ctx) => {
        const row = await rows.get({ id: conversation }, ctx);
        if (!row)
          throw domainError(
            "review_not_found",
            "This conversation isn't a review",
          );
        if (!(await exists(row.parent, ctx)))
          throw domainError(
            "conversation_not_found",
            "The reviewed conversation was deleted",
          );
        const { title } = await catalog.get({ id: conversation }, ctx);
        // A replayed tool call has the same call ID: the parent admits its report once.
        const requestId = `review:${createHash("sha256").update(`${conversation}:${callId}`).digest("hex")}`;
        const { submissionId } = await (await chat(row.parent, ctx)).send(
          {
            content: reportMessage(decode(row), title, report),
            requestId,
            whenBusy: "followUp",
          },
          withoutAbortSignal(ctx),
        );
        await self.tx(async (tx) => {
          const now = await tx.get(rows, { id: conversation });
          if (now)
            await tx.update(
              rows,
              { id: conversation },
              { reports: now.reports + 1 },
            );
        }, ctx);
        const parent = await catalog.get({ id: row.parent }, ctx);
        return { submissionId, parentTitle: parent.title };
      },
      rows: self.queries(
        rows,
        { map: decode },
        {
          one: ({ id }) => query(ReviewRows).where((r) => eq(r.id, id)),
          of: ({ parent }) =>
            query(ReviewRows)
              .where((r) => eq(r.parent, parent))
              .orderBy((r) => r.createdAt, "desc"),
        },
      ),
    };
  });
  host.serve(Reviews, (_, principal, self) => {
    const data = self.get(ReviewData, {});
    if (principal.kind === "worker") {
      const caller = (ctx: Ctx) => {
        const worker = ctx.principal;
        if (worker?.kind !== "worker") throw forbidden("Worker required");
        return worker.conversation;
      };
      return {
        variant: "worker",
        members: {
          mine: (_input, ctx) => data.mine({ conversation: caller(ctx) }, ctx),
          report: ({ callId, report }, ctx) =>
            data.report({ conversation: caller(ctx), callId, report }, ctx),
        },
      };
    }
    requireOwner(principal);
    return {
      variant: "owner",
      members: ownerMethods(data, ["prepare", "start"]),
    };
  });
  host.serve(ConversationReview, ({ id }, principal, self) => {
    requireOwner(principal);
    const data = self.get(ReviewData, {});
    const matching = self.liveQuery(data.rows.one, { id }, { first: 1 });
    return {
      variant: "owner",
      members: {
        review: self.derive([matching], ([{ rows }]) => rows[0] ?? null),
      },
    };
  });
  host.serve(ConversationReviews, ({ parent }, principal, self) => {
    requireOwner(principal);
    const data = self.get(ReviewData, {});
    const listed = self.liveQuery(data.rows.of, { parent }, { first: 200 });
    return {
      variant: "owner",
      members: { reviews: self.derive([listed], ([{ rows }]) => rows) },
    };
  });
});
