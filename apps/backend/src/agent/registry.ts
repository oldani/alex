import {
  createRegistry,
  defineExtension,
  section,
  hook,
  ToolTask,
  type HarnessSettings,
} from "@earendil-works/pi-durable";
import { createCodingTools } from "@earendil-works/pi-durable/tools";
import { createNodePhotonImages } from "@earendil-works/pi-durable/images/node";
import {
  queueModeSetting,
  retrySetting,
  toolExecutionSetting,
  type createSettingsStore,
} from "../settings/settings.js";

import { AlexTitles } from "./titles.js";

const snippets: Record<string, string> = {
  read: "Read file contents",
  write: "Create or overwrite files",
  edit: "Make precise file edits with exact text replacement, including multiple disjoint edits in one call",
  bash: "Execute bash commands (ls, grep, find, etc.)",
};
const guidelines: Record<string, string[]> = {
  read: ["Use read to examine files instead of cat or sed."],
  write: ["Use write only for new files or complete rewrites."],
  edit: [
    "Use edit for targeted changes. Batch changes to one file in a single call.",
    "Each edits[].oldText must exactly and uniquely match the original file. Keep matches short and non-overlapping; merge nearby changes without including large unchanged regions.",
  ],
};

/** Ported from pi's buildRules, without pi-specific environment or documentation instructions. */
function rules(names: string[]) {
  const result: string[] = [];
  if (
    (names.includes("bash") || names.includes("powershell")) &&
    !names.some((name) => ["grep", "find", "ls"].includes(name))
  ) {
    result.push(
      names.includes("powershell")
        ? names.includes("bash")
          ? "Use bash or PowerShell for file operations like listing, searching, and finding files"
          : "Use PowerShell for file operations like listing, searching, and finding files"
        : "Use bash for file operations like ls, rg, find",
    );
  }
  for (const name of names) result.push(...(guidelines[name] ?? []));
  result.push(
    "Be concise in your responses",
    "Show file paths clearly when working with files",
  );
  return [...new Set(result)].map((rule) => `- ${rule}`).join("\n");
}

export const AlexCore = defineExtension({
  name: "alex.core",
  // Durable keeps structuredOutput for programs, not transcript results. Preserve
  // shell metadata as details so every late-joining client gets exit/truncation info.
  hooks: [
    hook(ToolTask, {
      afterTool(call, result) {
        return call.name === "bash" && result.structuredOutput !== undefined
          ? {
              ...result,
              details: { structuredOutput: result.structuredOutput },
            }
          : result;
      },
    }),
  ],
  sections: [
    section(
      "preamble",
      () =>
        "You are a coding assistant running inside Alex, a coding agent harness. Help users inspect files, run commands, and modify code.",
      { tag: false },
    ),
    section(
      "tools",
      (input) =>
        `${input.agent.tools.map((tool) => `- ${tool.name}: ${snippets[tool.name] ?? tool.description.split("\n")[0]}`).join("\n") || "(none)"}\n\nAdditional tools may be available.`,
    ),
    section("rules", (input) =>
      rules(input.agent.tools.map((tool) => tool.name)),
    ),
    section("cwd", (input) => input.env?.cwd),
  ],
});

export async function createAlexRegistry() {
  const registry = createRegistry();
  registry.install(
    createCodingTools({ images: await createNodePhotonImages() }),
  );
  registry.install(AlexCore);
  registry.install(AlexTitles);
  return registry;
}

export function agentSettings(
  store: Awaited<ReturnType<typeof createSettingsStore>>,
): HarnessSettings {
  return {
    get retry() {
      return store.get(retrySetting);
    },
    get toolExecution() {
      return store.get(toolExecutionSetting);
    },
    get steeringMode() {
      return store.get(queueModeSetting.steering);
    },
    get followUpMode() {
      return store.get(queueModeSetting.followUp);
    },
  };
}
