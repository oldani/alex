import type { ResourceSummary as Resources } from "@plugins/resources/contract";

export type MenuItem = {
  /** What follows the `/`. */
  name: string;
  description: string;
  argumentHint?: string;
  /** `command` runs in the page instead of being sent. */
  kind: "command" | "template" | "skill";
};
/** Alex's own commands, listed first while a conversation exists. */
const BUILT_IN: MenuItem[] = [
  {
    name: "tree",
    description: "Pick a point to continue from",
    kind: "command",
  },
  {
    name: "review",
    description: "Review this conversation's changes in a new conversation",
    argumentHint:
      "[uncommitted | commit <ref> | range <from>[..<to>] | branch <base>] [instructions]",
    kind: "command",
  },
];

/**
 * The `/` menu for `query`: Alex's commands (with a conversation), templates, then skills; prefix matches before
 * other matches. The backend expands templates and skills at admission; anything else is sent as typed, as in pi.
 */
export function menuItems(
  query: string,
  resources: Resources | undefined,
  options: { conversation: boolean },
): MenuItem[] {
  const all: MenuItem[] = [
    ...(options.conversation ? BUILT_IN : []),
    ...(resources?.templates ?? []).map((template) => ({
      name: template.name,
      description: template.description,
      ...(template.argumentHint ? { argumentHint: template.argumentHint } : {}),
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
