import {
  defineExtension,
  defineTool,
  type Extension,
} from "@earendil-works/pi-durable";
import { obj, str } from "@earendil-works/pi-schema";
import {
  defineFacet,
  expectGranted,
  local,
  PluginError,
  type Ctx,
  type Reference,
  type With,
} from "@alex/app/v1";
import { withoutAbortSignal, type Context } from "@alex/app/v1/node";
import { Extensions, InputGates, WorkerProcess } from "@alex/app/v1/worker";
import { Reviews, REVIEWS_WORKER } from "./contract.ts";

type WorkerReviews = With<
  Reference<typeof Reviews>,
  (typeof REVIEWS_WORKER)[number]
>;

const ReviewTools = local("alex.review-tools", {
  version: 1,
  params: {},
  members: {},
});

type Report = (
  input: { callId: string; report: string },
  context: Context,
) => Promise<{ parentTitle: string }>;

const text = (value: string, isError = false) => ({
  output: [{ type: "text" as const, text: value }],
  isError,
});

/** The tool a review conversation reports with; its prompt is the conversation's first message. */
export function createReviewExtension(report: Report) {
  return defineExtension({
    name: "alex.review",
    tools: [
      defineTool({
        name: "report_review",
        description:
          "Sends your review report to the conversation whose changes you reviewed, and starts a turn there so its agent addresses the open findings. The report is Markdown with an `## Open` section (findings still to address, most important first, each with `path:line`, why it matters, and a suggested change) and a `## Fixed` section (what you changed in this folder); write None under an empty one. Each call sends a new message.",
        parameters: obj({
          report: str({ minLength: 1, maxLength: 100_000 }),
        }),
        // The server admits a report once per call ID, so a rerun after a restart sends nothing twice.
        replay: "safe",
        async execute(args, api, context) {
          try {
            const { parentTitle } = await report(
              { callId: api.callId, report: args.report },
              context,
            );
            return text(
              `Sent to "${parentTitle}". Its agent will address the open findings.`,
            );
          } catch (error) {
            if (context.abortSignal?.aborted) throw error;
            if (
              error instanceof PluginError &&
              error.code === "conversation_not_found"
            )
              return text(
                "The reviewed conversation was deleted. Give the report to the owner here instead.",
                true,
              );
            return text(
              error instanceof Error ? error.message : String(error),
              true,
            );
          }
        },
      }),
    ],
  });
}

/** Only a review conversation gets `report_review`; the server says which conversations are reviews. */
export default defineFacet((host) =>
  host.serve(ReviewTools, (_, self) => {
    const parts = self.registry(WorkerProcess);
    const extensions = self.writable<Readonly<Record<string, Extension>>>({});
    self.contribute(Extensions, extensions);
    /** Calls the server's `Reviews` as this worker, which names its own conversation. */
    const server = <T>(
      fn: (ref: WorkerReviews, ctx: Ctx) => Promise<T>,
      context: Context,
    ) => {
      const worker = parts.value;
      if (!worker) throw new Error("Worker is not open");
      return worker.root(
        async (ctx) =>
          fn(expectGranted(await ctx.get(Reviews, {}), ...REVIEWS_WORKER), ctx),
        context,
      );
    };
    // A conversation's review row is written before it exists and never changes: read once, kept for the object.
    let loading: Promise<void> | undefined;
    const load = (context: Context) =>
      (loading ??= server((ref, ctx) => ref.mine({}, ctx), context).then(
        (review) => {
          if (!review) return;
          extensions.set({
            "alex.review": createReviewExtension((input, on) =>
              server((ref, ctx) => ref.report(input, ctx), on),
            ),
          });
        },
        (error) => {
          loading = undefined;
          throw error;
        },
      ));
    // Before Durable resumes, so a replayed `report_review` finds its tool.
    self.open(
      async (ctx) => {
        await load(withoutAbortSignal(ctx)).catch((error) =>
          console.error("reviews: reading this conversation failed", error),
        );
      },
      () => {},
    );
    // The first send can't commit before the tool is there, even if the open's read failed.
    self.contribute(InputGates, {
      "alex.review": async (ctx) => {
        await load(withoutAbortSignal(ctx));
      },
    });
    return {};
  }),
);
