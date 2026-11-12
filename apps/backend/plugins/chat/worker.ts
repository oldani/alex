import {
  configure,
  LiveDoc,
  ROOT_CONVERSATION_ID,
  type EntryId,
  type SubmissionId,
  type UsageState,
} from "@earendil-works/pi-durable";
import {
  defineFacet,
  requireOwner,
  ownerMethods,
  domainError,
  inVariant,
  compile,
  thinkingSchema,
} from "@alex/app/v1";
import { withoutAbortSignal } from "@alex/app/v1/node";
import {
  harnessOf,
  workerOf,
  HarnessConfig,
  InputGates,
  InputExpansions,
  ConversationDoc,
  textOf,
  ContextTally,
} from "@alex/app/v1/worker";
import { Chat, Conversation, modelSchema, type ChatMeta } from "./contract.ts";
import { Conversations } from "../conversations/contract.ts";
import { StatusReport } from "../status/contract.ts";
const modelCheck = compile(modelSchema),
  thinkingCheck = compile(thinkingSchema);
function numericId<T extends number>(value: string): T {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 1)
    throw domainError("conversation_not_found", "Invalid entry ID");
  return parsed as T;
}
import type { Factory } from "@earendil-works/chord";
import type { AlexPrincipal } from "@alex/app/v1";
export default defineFacet((host) => {
  const factory: Factory<typeof Conversation, AlexPrincipal> = (
    { conversation: id },
    self,
  ) => {
    const harness = harnessOf(self),
      worker = workerOf(self);
    const config = self.registry(HarnessConfig),
      gates = self.registry(InputGates),
      expansions = self.registry(InputExpansions);
    const catalog = self.get(Conversations, {});
    const status = self.get(StatusReport, {});
    const root = self.open(
      async (ctx) => {
        const c = await harness().durable.conversation(
          ROOT_CONVERSATION_ID,
          ctx,
        );
        if (!c) throw new Error("Conversation missing");
        return c;
      },
      () => {},
    );
    const view = self.follow((observer, ctx) =>
      harness().durable.observeConversation(
        ROOT_CONVERSATION_ID,
        observer,
        ctx,
      ),
    );
    const document = self.follow((observer, ctx) =>
      harness().durable.observeDoc(
        ConversationDoc,
        ROOT_CONVERSATION_ID,
        observer,
        ctx,
      ),
    );
    const meta = self.derive([document], ([value]) => {
      if (!value) throw new Error("Metadata missing");
      const { titleAttempted: _attempted, ...meta } = value;
      return meta;
    });
    const stats = self.writable({ contextTokens: 0, cost: 0 });
    const tally = new ContextTally();
    let counted = false;
    self.on(view, async ({ value }, ctx) => {
      if (!counted || !tally.advance(value)) {
        tally.reset(await root.value.context(ctx));
        counted = true;
        tally.advance(view.value);
      }
      const usage = value.docs["pi.usage"] as UsageState | undefined;
      const cost = Object.values(usage?.models ?? {}).reduce(
        (sum, model) => sum + model.cost.total,
        0,
      );
      stats.set({ contextTokens: tally.stats.contextTokens, cost });
    });
    const report = async (ctx: import("@alex/app/v1").Ctx, activity = true) => {
      const value = meta.value,
        init = worker().init;
      await worker().root(async (c) => {
        const target = inVariant(catalog, "worker");
        if (!target) throw new Error("Catalog unavailable");
        await target.report(
          {
            id,
            generation: init.generation,
            title: value.title,
            titleSource: value.titleSource,
            settled: value.settled,
            model: value.model,
            thinking: value.thinking,
            ...(activity ? { updatedAt: Date.now() } : {}),
          },
          c,
        );
      }, withoutAbortSignal(ctx));
      if (activity) await status.push({}, ctx);
    };
    self.on(meta, async (_, ctx) => report(ctx, false));
    const models = () => config.value.get("default")?.models();
    const requireModel = async (model: ChatMeta["model"]) => {
      const available = models();
      if (
        !available?.getModel(model.provider, model.modelId) ||
        !(await available.checkAuth(model.provider).catch(() => undefined))
      )
        throw domainError(
          "model_unavailable",
          "Connect this model's provider in Settings",
        );
    };
    async function change(
      change: import("@alex/app/v1").Static<
        typeof import("./contract.ts").configureSchema
      >,
      ctx: import("@alex/app/v1").Ctx,
    ) {
      if (change.model) await requireModel(change.model);
      await root.value.commit(async (tx) => {
        const doc = await tx.doc(ConversationDoc, ROOT_CONVERSATION_ID);
        if (change.settled && (await tx.doc(LiveDoc, ROOT_CONVERSATION_ID)).run)
          throw domainError(
            "conversation_busy",
            "Stop the conversation before settling it",
          );
        if (change.title !== undefined) {
          doc.title = change.title.trim();
          doc.titleSource = "user";
        }
        if (change.settled !== undefined) doc.settled = change.settled;
        if (change.model) doc.model = change.model;
        if (change.thinking) doc.thinking = change.thinking;
        await configure(tx, ROOT_CONVERSATION_ID, {
          ...(change.model ? { model: change.model } : {}),
          ...(change.thinking ? { thinkingLevel: change.thinking } : {}),
        });
      }, ctx);
      await report(ctx);
      return meta.value;
    }
    return {
      view,
      meta,
      stats: self.derive([stats], ([value]) => value),
      send: async (input, ctx) =>
        worker().liveness.call(async () => {
          for (const gate of gates.value.values()) await gate(ctx);
          await requireModel(meta.value.model);
          const text = textOf(input.content).trim();
          const command =
            /^\/(model|thinking|settle|rename)(?:\s+([\s\S]*))?$/.exec(text);
          if (command) {
            const arg = command[2]?.trim() ?? "";
            if (command[1] === "rename") await change({ title: arg }, ctx);
            else if (command[1] === "settle")
              await change({ settled: true }, ctx);
            else if (command[1] === "thinking") {
              if (!thinkingCheck.check(arg))
                throw domainError(
                  "model_unavailable",
                  "Unknown thinking level",
                );
              await change({ thinking: arg }, ctx);
            } else {
              const [provider, ...parts] = arg.split("/");
              const model = {
                provider: provider ?? "",
                modelId: parts.join("/"),
              };
              if (!modelCheck.check(model))
                throw domainError("model_unavailable", "Choose provider/model");
              await change({ model }, ctx);
            }
            return { submissionId: "0" };
          }
          const submissionId = await root.value.commit(async (tx) => {
            const previous = await tx.submissionByRequest(
              ROOT_CONVERSATION_ID,
              input.requestId,
            );
            let content = input.content;
            if (!previous) {
              const expand = (text: string) => {
                for (const expansion of expansions.value.values())
                  text = expansion(text);
                return text;
              };
              content =
                typeof content === "string"
                  ? expand(content)
                  : content.map((part, index) =>
                      index === 0 && part.type === "text"
                        ? { ...part, text: expand(part.text) }
                        : part,
                    );
            }
            const doc = await tx.doc(ConversationDoc, ROOT_CONVERSATION_ID);
            doc.settled = false;
            return root.value.submit(tx, {
              type: "input",
              content,
              requestId: input.requestId,
              ...(input.whenBusy ? { whenBusy: input.whenBusy } : {}),
            });
          }, ctx);
          await report(ctx);
          return { submissionId: String(submissionId) };
        }),
      configure: change,
      abort: async (_, ctx) => {
        await root.value.abort(ctx);
        await report(ctx);
        return null;
      },
      continue: async ({ requestId }, ctx) =>
        worker().liveness.call(async () => {
          await requireModel(meta.value.model);
          const submissionId = await root.value.commit(async (tx) => {
            (await tx.doc(ConversationDoc, ROOT_CONVERSATION_ID)).settled =
              false;
            return root.value.submit(tx, { type: "continue", requestId });
          }, ctx);
          await report(ctx);
          return { submissionId: String(submissionId) };
        }),
      withdraw: async ({ submissionId }, ctx) => {
        const result = await harness().durable.abortSubmission(
          numericId<SubmissionId>(submissionId),
          ctx,
          ROOT_CONVERSATION_ID,
        );
        if (result === "not_found")
          throw domainError(
            "conversation_not_found",
            "Queued message not found",
          );
        return null;
      },
      entries: async (input, ctx) => {
        const order = input.order ?? "descending";
        const page = await root.value.entries(
          {
            order,
            ...(input.min ? { minEntryId: numericId<EntryId>(input.min) } : {}),
            ...(input.max ? { maxEntryId: numericId<EntryId>(input.max) } : {}),
          },
          input.limit ?? 50,
          undefined,
          ctx,
        );
        const last = page.items.at(-1),
          next = last && last.id + (order === "descending" ? -1 : 1);
        return {
          items: page.items,
          ...(page.next && next ? { next: String(next) } : {}),
        };
      },
    };
  };
  host.serve(Conversation, factory);
  host.serve(Chat, ({ conversation }, principal, self) => {
    if (principal.kind !== "owner" && principal.kind !== "server")
      requireOwner(principal);
    const data = self.get(Conversation, { conversation });
    return {
      variant: "owner",
      members: {
        view: data.view,
        meta: data.meta,
        stats: data.stats,
        ...(principal.kind === "server"
          ? {
              send: data.send,
              entries: data.entries,
              withdraw: data.withdraw,
              abort: data.abort,
              continue: data.continue,
              configure: data.configure,
            }
          : ownerMethods(data, [
              "send",
              "entries",
              "withdraw",
              "abort",
              "continue",
              "configure",
            ])),
      },
    };
  });
});
