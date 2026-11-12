import type { ResourceSummary as Resources } from "@plugins/resources/contract";

export type MenuItem = {
  /** What follows the `/`. */
  name: string;
  description: string;
  argumentHint?: string;
  kind: "template" | "skill";
};

/**
 * The `/` menu for `query`: templates, then skills; prefix matches before other matches. The backend expands
 * them at admission; anything else is sent as typed, as in pi.
 */
export function menuItems(
  query: string,
  resources: Resources | undefined,
): MenuItem[] {
  const all: MenuItem[] = [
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
