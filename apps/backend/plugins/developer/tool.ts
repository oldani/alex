// The `apply_changes` tool and the prompt section of a conversation working on Alex itself.
// Adapted from pi/apps/p2/plugins/dev-tools/tool.ts (MIT).
import {
  defineExtension,
  defineTool,
  section,
} from "@earendil-works/pi-durable";
import { obj } from "@earendil-works/pi-schema";
import type { Context } from "@alex/app/v1/node";
import type { ApplyResult, PluginOutcome } from "./contract.ts";

const pluginLines = (plugins: readonly PluginOutcome[]) =>
  plugins.flatMap(({ plugin, outcome, errors }) => [
    `${plugin}: ${outcome}`,
    ...(errors ?? []).map((error) => `  ${error}`),
  ]);

/** What the agent reads for `result`; `isError` when nothing was applied or a plugin failed. */
export function resultText(result: ApplyResult, now = Date.now()) {
  switch (result.kind) {
    case "current":
      return {
        text: `Alex is up to date. The server started ${Math.max(0, Math.round((now - result.startedAt) / 1000))} seconds ago.`,
        isError: false,
      };
    case "refused": {
      const reason =
        result.check === "supervisor"
          ? "Nothing applied: server code changed, and this Alex doesn't run under the supervisor that restarts it. The owner can stop it and run npm start."
          : result.check === "plugins"
            ? [
                "Nothing applied: a plugin failed to build.",
                ...pluginLines(result.plugins),
              ].join("\n")
            : `Nothing applied: the ${result.check === "typecheck" ? "typecheck" : "web build"} failed.\n\n${result.output}`;
      return { text: reason, isError: true };
    }
    case "applied": {
      const lines = [
        ...(result.web
          ? ["Web app rebuilt. Refresh open pages to load it."]
          : []),
        ...pluginLines(result.plugins),
        ...(result.restartRequested
          ? [
              "Restart requested. This conversation continues on the new server once it is ready.",
            ]
          : []),
      ];
      return {
        text: lines.join("\n") || "Nothing to apply.",
        isError: result.plugins.some((each) => each.outcome === "failed"),
      };
    }
  }
}

/** The tool and its section; the worker facet contributes them only to conversations in the checkout. */
export function createDeveloperExtension(
  apply: (context: Context) => Promise<ApplyResult>,
) {
  return defineExtension({
    name: "alex.developer",
    sections: [
      section(
        "alex_development",
        () =>
          "You're working on the Alex checkout that runs this conversation. Saving a file changes nothing that runs. When a change to Alex is done and tested, call apply_changes. It applies web, plugin, and server changes, whichever are needed.",
      ),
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
            const { text, isError } = resultText(await apply(context));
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
