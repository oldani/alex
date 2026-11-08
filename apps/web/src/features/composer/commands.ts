import type { ModelInfo, Resources, ThinkingLevel } from "@alex/protocol";
import { parseSlash } from "./tokens";

export type BuiltinName =
  | "model"
  | "thinking"
  | "new"
  | "settings"
  | "settle"
  | "rename";
type Builtin = {
  name: BuiltinName;
  description: string;
  argumentHint?: string;
  /** Needs an existing conversation. */
  conversation?: boolean;
};
export const BUILTINS: readonly Builtin[] = [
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
  { name: "new", description: "Start a new conversation in this project" },
  { name: "settings", description: "Open Settings" },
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

export type Resolved =
  | { kind: "builtin"; name: BuiltinName; args: string }
  /** A template or skill; the backend expands it (and answers `unknown_command` when it isn't one). */
  | { kind: "expand" }
  | { kind: "text" };

/** What sending `text` does. Unknown commands are sent as text, as pi does. */
export function resolveCommand(
  text: string,
  resources: Resources | undefined,
  hasConversation: boolean,
): Resolved {
  const command = parseSlash(text);
  if (!command) return { kind: "text" };
  const builtin = BUILTINS.find((item) => item.name === command.name);
  if (builtin && (hasConversation || !builtin.conversation))
    return { kind: "builtin", name: builtin.name, args: command.args };
  if (builtin) return { kind: "text" };
  // Before resources load, let the backend decide.
  if (!resources) return { kind: "expand" };
  const known = command.name.startsWith("skill:")
    ? resources.skills.some((skill) => `skill:${skill.name}` === command.name)
    : resources.templates.some((template) => template.name === command.name);
  return known ? { kind: "expand" } : { kind: "text" };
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
