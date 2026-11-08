import {
  defineExtension,
  defineTask,
  GenerationTask,
  hook,
  runEndTask,
} from "@earendil-works/pi-durable";
import { AlexConversationDoc } from "./conversation-doc.js";

const GenerateTitle = defineTask<{ request: string }, { phase: "run" }, null>({
  name: "alex.title",
  version: 1,
  initial: () => ({ phase: "run" }),
  phases: {
    run: async (task, runtime, context) => {
      const doc = await runtime.snapshot(
        AlexConversationDoc,
        runtime.conversationId,
        context,
      );
      await runtime.commit(async (tx) => {
        (
          await tx.doc(AlexConversationDoc, runtime.conversationId)
        ).titleAttempted = true;
      }, context);
      if (doc && doc.titleSource === "auto" && doc.deletedAt === null) {
        try {
          const agent = await runtime.agent(context);
          const model =
            agent.model &&
            runtime.models.getModel(agent.model.provider, agent.model.modelId);
          if (model) {
            const response = await runtime.models.completeSimple(
              model,
              {
                messages: [
                  {
                    role: "user",
                    content:
                      "Give a 3–6 word title for this request. Reply with the title only.\n\n" +
                      task.input.request,
                    timestamp: 0,
                  },
                ],
              },
              {
                maxTokens: 30,
                maxRetries: 0,
                signal: AbortSignal.any([
                  runtime.signal,
                  AbortSignal.timeout(15_000),
                ]),
              },
            );
            const title = response.content
              .filter((part) => part.type === "text")
              .map((part) => part.text)
              .join("")
              .trim()
              .split("\n")[0]
              ?.replace(/^["'`#\s]+|["'`\s]+$/g, "")
              .slice(0, 80);
            if (
              title &&
              response.stopReason !== "error" &&
              response.stopReason !== "aborted"
            ) {
              await runtime.commit(async (tx) => {
                const current = await tx.doc(
                  AlexConversationDoc,
                  runtime.conversationId,
                );
                // A rename or deletion while the request was running always wins.
                if (
                  current.titleSource === "auto" &&
                  current.deletedAt === null
                )
                  current.title = title;
              }, context);
            }
          }
        } catch {
          // Titles are best-effort. Keep the first-line fallback, including on auth errors.
        }
      }
      await runtime.commit(
        () => ({
          status: "terminal",
          outcome: { status: "completed", result: null },
        }),
        context,
      );
    },
  },
  abort: async (_task, runtime, context) => {
    await runtime.commit(
      () => ({ status: "terminal", outcome: { status: "aborted" } }),
      context,
    );
  },
});

export const AlexTitles = defineExtension({
  name: "alex.titles",
  tasks: [GenerateTitle],
  hooks: [
    hook(GenerationTask, {
      afterRun: async (_run, api, context) => {
        const doc = await api.snapshot(
          AlexConversationDoc,
          api.conversationId,
          context,
        );
        if (
          doc?.titleSource !== "auto" ||
          doc.titleAttempted ||
          doc.deletedAt !== null
        )
          return;
        const page = await api.entries(
          { order: "ascending" },
          1,
          undefined,
          context,
        );
        const message = page.items[0]?.model?.find(
          (message) => message.role === "user",
        );
        if (message?.role !== "user") return;
        const request =
          typeof message.content === "string"
            ? message.content
            : message.content
                .filter((part) => part.type === "text")
                .map((part) => part.text)
                .join("\n");
        return { tasks: [runEndTask(GenerateTitle, { request })] };
      },
    }),
  ],
});
