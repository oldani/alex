import type { ModelInfo } from "@plugins/providers/contract";
import type { ResourceSummary as Resources } from "@plugins/resources/contract";
import type { ThinkingLevel } from "@plugins/settings/contract";
import { parseSlash } from "./tokens";

export type BuiltinName = "model" | "thinking" | "settle" | "rename";
type BuiltinCommand = {
  name: BuiltinName;
  description: string;
  argumentHint?: string;
  /** Needs an existing conversation. */
  conversation?: boolean;
};
export const BUILTINS: readonly BuiltinCommand[] = [
  {
    name: "model",
    description: "Switch models, or open the model picker",
    argumentHint: "[name]",
  },
  {
    name: "thinking",
    description: "Set the thinking level, or open its picker",
    argumentHint: "[level]",
  },
  {
    name: "settle",
    description: "Settle this conversation",
    conversation: true,
  },
  {
    name: "rename",
    description: "Rename this conversation",
    argumentHint: "<title>",
    conversation: true,
  },
];

export type MenuItem = {
  /** What follows the `/`. */
  name: string;
  description: string;
  argumentHint?: string;
  kind: "builtin" | "template" | "skill";
};

/** The `/` menu for `query`: built-ins, then templates, then skills; prefix matches before other matches. */
export function menuItems(
  query: string,
  resources: Resources | undefined,
  hasConversation: boolean,
): MenuItem[] {
  const builtins = BUILTINS.filter(
    (command) => hasConversation || !command.conversation,
  );
  const taken = new Set<string>(BUILTINS.map((command) => command.name));
  const all: MenuItem[] = [
    ...builtins.map((command) => ({ ...command, kind: "builtin" as const })),
    ...(resources?.templates ?? [])
      // A built-in wins over a template of the same name, as in pi.
      .filter((template) => !taken.has(template.name))
      .map((template) => ({
        name: template.name,
        description: template.description,
        ...(template.argumentHint
          ? { argumentHint: template.argumentHint }
          : {}),
        kind: "template" as const,
      })),
    ...(resources?.skills ?? []).map((skill) => ({
      name: `skill:${skill.name}`,
      description: skill.description,
      kind: "skill" as const,
    })),
  ];
  const needle = query.toLowerCase();
  const prefix = all.filter((item) =>
    item.name.toLowerCase().startsWith(needle),
  );
  const rest = all.filter(
    (item) =>
      !item.name.toLowerCase().startsWith(needle) &&
      item.name.toLowerCase().includes(needle),
  );
  return [...prefix, ...rest];
}

export type Builtin = { name: BuiltinName; args: string };

/**
 * The built-in command `text` runs, if any. Everything else is sent: the backend expands templates and skills,
 * and unknown commands go as typed, as in pi.
 */
export function resolveBuiltin(
  text: string,
  hasConversation: boolean,
): Builtin | undefined {
  const command = parseSlash(text);
  if (!command) return undefined;
  const builtin = BUILTINS.find((item) => item.name === command.name);
  return builtin && (hasConversation || !builtin.conversation)
    ? { name: builtin.name, args: command.args }
    : undefined;
}

/** The model `query` names: an exact id or name, else the only one containing it. */
export function matchModel(models: readonly ModelInfo[], query: string) {
  const needle = query.toLowerCase();
  const exact = models.find(
    (model) =>
      model.id.toLowerCase() === needle || model.name.toLowerCase() === needle,
  );
  if (exact) return exact;
  const partial = models.filter(
    (model) =>
      model.id.toLowerCase().includes(needle) ||
      model.name.toLowerCase().includes(needle),
  );
  return partial.length === 1 ? partial[0] : undefined;
}

export function matchThinking(
  levels: readonly ThinkingLevel[],
  query: string,
): ThinkingLevel | undefined {
  return levels.find((level) => level === query.toLowerCase());
}
