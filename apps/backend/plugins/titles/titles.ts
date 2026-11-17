import {
  defineExtension,
  defineTask,
  GenerationTask,
  hook,
  runEndTask,
  type ModelRef,
  type TaskRuntime,
} from "@earendil-works/pi-durable";
import type { Context } from "@earendil-works/chord/context";
import type { Api, Model } from "@earendil-works/pi-ai";
import { textOf } from "@alex/app/v1";
import { conversationMeta, metaDraft } from "@alex/app/v1/worker";

const PROMPT =
  "Give a 3–6 word title for this request. Reply with the title only.\n\n";
const TIMEOUT_MS = 15_000;

type Runtime = TaskRuntime<{ request: string }, { phase: "run" }, null, object>;
const price = (model: Model<Api>) => model.cost.input + model.cost.output;

/**
 * The cheapest text model of the conversation's provider: it shares the conversation's credentials, and a title
 * needs no reasoning. Falls back to the conversation's model when the catalog has no prices.
 */
export function titleModel(models: Runtime["models"], ref: ModelRef) {
  const current = models.getModel(ref.provider, ref.modelId);
  const cheaper = models
    .getModels(ref.provider)
    .filter((model) => model.input.includes("text") && price(model) > 0)
    .sort((a, b) => price(a) - price(b))[0];
  return current && cheaper && price(cheaper) < price(current)
    ? cheaper
    : (current ?? cheaper);
}

/** One cheap request (no tools, no reasoning); undefined when it fails or says nothing. */
async function generateTitle(
  runtime: Runtime,
  request: string,
  context: Context,
) {
  const { model: ref } = await runtime.agent(context);
  const model = ref && titleModel(runtime.models, ref);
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

export function createAlexTitles(report: (ctx: Context) => Promise<void>) {
  const GenerateTitle = defineTask<{ request: string }, { phase: "run" }, null>(
    {
      name: "alex.title",
      version: 1,
      initial: () => ({ phase: "run" }),
      phases: {
        run: async (task, runtime, context) => {
          // The title is the conversation's, whichever branch ran. Mark the attempt first: a restart or failure never asks twice.
          await runtime.commit(async (tx) => {
            (await metaDraft(tx)).titleAttempted = true;
          }, context);
          // Titles are best-effort; any failure keeps the first-line fallback.
          const title = await generateTitle(
            runtime,
            task.input.request,
            context,
          ).catch(() => undefined);
          await runtime.commit(async (tx) => {
            const doc = await metaDraft(tx);
            // A rename or deletion while the request was running always wins.
            if (title && doc.titleSource === "auto") doc.title = title;
            return {
              status: "terminal",
              outcome: { status: "completed", result: null },
            };
          }, context);
          await report(context);
        },
      },
      abort: async (_task, runtime, context) => {
        await runtime.commit(
          () => ({ status: "terminal", outcome: { status: "aborted" } }),
          context,
        );
      },
    },
  );

  return defineExtension({
    name: "alex.titles",
    tasks: [GenerateTitle],
    hooks: [
      hook(GenerationTask, {
        afterRun: async (_run, api, context) => {
          const doc = await conversationMeta(api, context);
          if (doc?.titleSource !== "auto" || doc.titleAttempted) return;
          // The run's branch: its fork-aware history starts with the conversation's first message.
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
}
