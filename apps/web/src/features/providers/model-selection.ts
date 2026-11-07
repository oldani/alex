import type { ModelInfo, ModelSelection } from "@alex/protocol";
export const THINKING_LEVELS = [
  "off",
  "minimal",
  "low",
  "medium",
  "high",
  "xhigh",
  "max",
] as const;
const levels: readonly string[] = THINKING_LEVELS;
export const capitalize = (value: string) =>
  value.charAt(0).toUpperCase() + value.slice(1);
export function modelKey(model: ModelSelection) {
  return JSON.stringify([model.provider, model.modelId]);
}
export function selection(model: ModelInfo): ModelSelection {
  return { provider: model.provider, modelId: model.id };
}
/** Match pi-ai: next supported level at or above the request, then the highest below it. */
export function clampThinking(
  supported: readonly string[],
  requested: string,
): string {
  if (supported.includes(requested)) return requested;
  const index = levels.indexOf(requested);
  if (index === -1) return supported[0] ?? "off";
  return (
    levels.slice(index).find((level) => supported.includes(level)) ??
    levels
      .slice(0, index)
      .reverse()
      .find((level) => supported.includes(level)) ??
    supported[0] ??
    "off"
  );
}
export function nextItem<T>(items: readonly T[], current: T): T | undefined {
  return items[(items.indexOf(current) + 1) % items.length];
}
