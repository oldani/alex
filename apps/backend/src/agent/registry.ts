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
import { createCodemodeExtension } from "@earendil-works/pi-durable/codemode";
import type { CodemodeSandbox } from "@earendil-works/pi-codemode";
import {
  queueModeSetting,
  retrySetting,
  toolExecutionSetting,
  type createSettingsStore,
} from "../settings/settings.js";

import { AlexTitles } from "./titles.js";
import { AlexConversationDoc } from "./conversation-doc.js";
import type { ResourceLoader } from "../resources/loader.js";
import { renderProjectContext } from "../resources/context-files.js";
import { formatSkillsForPrompt } from "../resources/skills.js";

const snippets: Record<string, string> = {
  read: "Read file contents",
  write: "Create or overwrite files",
  edit: "Make precise file edits with exact text replacement, including multiple disjoint edits in one call",
  bash: "Execute bash commands (ls, grep, find, etc.)",
  codemode: "Run JavaScript that calls other tools",
};
const guidelines: Record<string, string[]> = {
  read: ["Use read to examine files instead of cat or sed."],
  write: ["Use write only for new files or complete rewrites."],
  edit: [
    "Use edit for targeted changes. Batch changes to one file in a single call.",
    "Each edits[].oldText must exactly and uniquely match the original file. Keep matches short and non-overlapping; merge nearby changes without including large unchanged regions.",
  ],
  codemode: [
    "Use codemode to batch independent tool calls (Promise.allSettled), chain them, or filter large output, instead of many separate calls.",
  ],
};

/**
 * Ported from pi's buildRules for the tools Alex installs (no PowerShell, grep, find, or ls tools), without
 * pi-specific environment or documentation instructions.
 */
function rules(names: string[]) {
  const result = names.includes("bash")
    ? ["Use bash for file operations like ls, rg, find"]
    : [];
  for (const name of names) result.push(...(guidelines[name] ?? []));
  result.push(
    "Be concise in your responses",
    "Show file paths clearly when working with files",
  );
  return result.map((rule) => `- ${rule}`).join("\n");
}

/** The tool the skills section tells the model to read skill files with, as pi chooses it; none omits the section. */
function skillReader(agent: {
  tools: readonly { name: string }[];
  callable: readonly { name: string }[];
}) {
  const offered = agent.tools.map((tool) => tool.name);
  const callable = agent.callable.map((tool) => tool.name);
  if (offered.includes("read")) return "read" as const;
  if (offered.includes("bash")) return "bash" as const;
  if (callable.includes("read") || callable.includes("bash"))
    return "indirect" as const;
  return undefined;
}

/**
 * Alex's prompt and tool conventions. `resources` supplies context files and skills for the request's cwd;
 * scratch conversations get global resources only.
 */
export const createAlexCore = (resources: ResourceLoader) =>
  defineExtension({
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
      section("project_context", async (input, context) => {
        const { contextFiles } = resources.load(
          await resourceCwd(input, context),
        );
        return contextFiles.length > 0
          ? renderProjectContext(contextFiles)
          : undefined;
      }),
      section("skills", async (input, context) => {
        const reader = skillReader(input.agent);
        if (!reader) return undefined;
        const { skills } = resources.load(await resourceCwd(input, context));
        return formatSkillsForPrompt(skills, reader) || undefined;
      }),
      section("cwd", (input) => input.env?.cwd),
    ],
  });

/** The cwd whose project resources apply, or `null` for a scratch conversation (or no environment). */
async function resourceCwd(
  input: Parameters<Parameters<typeof section>[1]>[0],
  context: Parameters<Parameters<typeof section>[1]>[1],
) {
  const cwd = input.env?.cwd;
  if (!cwd) return null;
  const doc = await input.read.snapshot(
    AlexConversationDoc,
    input.conversationId,
    context,
  );
  return doc?.scratch ? null : cwd;
}

/** `sandbox` runs codemode scripts; the caller closes it before closing the Harness. */
export async function createAlexRegistry(
  resources: ResourceLoader,
  sandbox: CodemodeSandbox,
) {
  const registry = createRegistry();
  registry.install(
    createCodingTools({ images: await createNodePhotonImages() }),
  );
  registry.install(createAlexCore(resources));
  // After alex.core: sections render in install order, and the preamble comes first.
  registry.install(createCodemodeExtension({ sandbox }));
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
