// The `apply_changes` tool and the prompt section of a conversation working on Alex itself.
// Adapted from pi/apps/p2/plugins/dev-tools/tool.ts (MIT).
import { relative, sep, isAbsolute } from "node:path";
import {
  defineExtension,
  defineTool,
  section,
} from "@earendil-works/pi-durable";
import { obj } from "@earendil-works/pi-schema";
import type { Context } from "@alex/app/v1/node";
import type { ApplyResult } from "./contract.ts";

/** Whether `path` is `parent` or inside it. */
export function inside(parent: string, path: string) {
  const rest = relative(parent, path);
  return (
    rest === "" ||
    (!isAbsolute(rest) && rest !== ".." && !rest.startsWith(`..${sep}`))
  );
}

/** What the agent reads for `result`; `isError` when a plugin failed. */
export function resultText(result: ApplyResult, now = Date.now()) {
  switch (result.kind) {
    case "current":
      return {
        text: [
          `Alex is up to date. The server started ${Math.max(0, Math.round((now - result.startedAt) / 1000))} seconds ago.`,
          ...(result.webSkipped ? [WEB_SKIPPED] : []),
        ].join("\n"),
        isError: false,
      };
    case "refused":
      return {
        text: `Nothing applied: the ${result.check === "typecheck" ? "typecheck" : "web build"} failed.\n\n${result.output}`,
        isError: true,
      };
    case "applied": {
      const lines = [
        ...(result.web ? ["Web app rebuilt; open pages reload."] : []),
        ...(result.webSkipped ? [WEB_SKIPPED] : []),
        ...result.plugins.flatMap(({ plugin, outcome, errors }) => [
          `${plugin}: ${outcome === "skipped" ? "skipped, because another plugin failed to build" : outcome}`,
          ...(errors ?? []).map((error) => `  ${error}`),
        ]),
        ...(result.restarting
          ? [
              "Restarting Alex. This conversation continues on its own afterwards.",
            ]
          : []),
      ];
      return {
        text: lines.join("\n") || "Nothing to apply.",
        isError: result.plugins.some(
          (each) => each.outcome === "failed" || each.outcome === "skipped",
        ),
      };
    }
  }
}
const WEB_SKIPPED =
  "The web app wasn't checked: ALEX_WEB_DIST points outside this checkout.";

export function createDeveloperExtension(options: {
  apply: (context: Context) => Promise<ApplyResult>;
  /** The checkout the server runs from, once known. */
  checkout: () => string | undefined;
}) {
  return defineExtension({
    name: "alex.developer",
    sections: [
      section("alex_development", (input) => {
        const checkout = options.checkout();
        const cwd = input.env?.cwd;
        return checkout && cwd && inside(checkout, cwd)
          ? "You're working on the Alex checkout that runs this conversation. Saving a file changes nothing that runs. When a change to Alex is done and tested, call apply_changes. It applies web, plugin, and server changes, whichever are needed."
          : undefined;
      }),
    ],
    tools: [
      defineTool({
        name: "apply_changes",
        description:
          "Applies your finished changes to the Alex that runs this conversation. It runs the typecheck, then rebuilds the web app, reloads changed plugins, or restarts the server, whichever the changes need. Call it once your edits are done and tested. A failed check applies nothing.",
        parameters: obj({}),
        // A restart can cut the call off; the rerun on the new server finds nothing changed.
        replay: "safe",
        async execute(_args, _api, context) {
          try {
            const { text, isError } = resultText(await options.apply(context));
            return { output: [{ type: "text" as const, text }], isError };
          } catch (error) {
            if (context.abortSignal?.aborted) throw error;
            return {
              output: [
                {
                  type: "text" as const,
                  text: error instanceof Error ? error.message : String(error),
                },
              ],
              isError: true,
            };
          }
        },
      }),
    ],
  });
}
