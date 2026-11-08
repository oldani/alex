import {
  defineExtension,
  defineTask,
  GenerationTask,
  hook,
  runEndTask,
  type TaskRuntime,
} from "@earendil-works/pi-durable";
import type { Context } from "@earendil-works/chord/context";
import { AlexConversationDoc, textOf } from "./conversation-doc.js";

const PROMPT =
  "Give a 3–6 word title for this request. Reply with the title only.\n\n";
const TIMEOUT_MS = 15_000;

/** One cheap request (no tools, no reasoning) with the conversation's model; undefined when it fails or says nothing. */
async function generateTitle(
  runtime: TaskRuntime<{ request: string }, { phase: "run" }, null, object>,
  request: string,
  context: Context,
) {
  const { model: ref } = await runtime.agent(context);
  const model = ref && runtime.models.getModel(ref.provider, ref.modelId);
  if (!model) return undefined;
  const response = await runtime.models.completeSimple(
    model,
    { messages: [{ role: "user", content: PROMPT + request, timestamp: 0 }] },
    {
      maxTokens: 30,
      maxRetries: 0,
      signal: AbortSignal.any([
        runtime.signal,
        AbortSignal.timeout(TIMEOUT_MS),
      ]),
    },
  );
  if (response.stopReason === "error" || response.stopReason === "aborted")
    return undefined;
  return (
    textOf(response.content)
      .trim()
      .split("\n")[0]
      ?.replace(/^["'`#\s]+|["'`\s]+$/g, "")
      .slice(0, 80) || undefined
  );
}

const GenerateTitle = defineTask<{ request: string }, { phase: "run" }, null>({
  name: "alex.title",
  version: 1,
  initial: () => ({ phase: "run" }),
  phases: {
    run: async (task, runtime, context) => {
      const id = runtime.conversationId;
      // Mark the attempt first: a restart or failure never asks twice.
      await runtime.commit(async (tx) => {
        (await tx.doc(AlexConversationDoc, id)).titleAttempted = true;
      }, context);
      // Titles are best-effort; any failure keeps the first-line fallback.
      const title = await generateTitle(
        runtime,
        task.input.request,
        context,
      ).catch(() => undefined);
      await runtime.commit(async (tx) => {
        const doc = await tx.doc(AlexConversationDoc, id);
        // A rename or deletion while the request was running always wins.
        if (title && doc.titleSource === "auto" && doc.deletedAt === null)
          doc.title = title;
        return {
          status: "terminal",
          outcome: { status: "completed", result: null },
        };
      }, context);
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
        return {
          tasks: [
            runEndTask(GenerateTitle, { request: textOf(message.content) }),
          ],
        };
      },
    }),
  ],
});
