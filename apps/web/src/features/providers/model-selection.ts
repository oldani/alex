import type { ModelInfo } from "../../../../backend/plugins/providers/contract";
import type {
  ModelSelection,
  ThinkingLevel,
} from "../../../../backend/plugins/settings/contract";
import { THINKING_LEVELS } from "../../../../backend/plugins/providers/contract";
export function modelKey(model: ModelSelection) {
  return JSON.stringify([model.provider, model.modelId]);
}
export function selection(model: ModelInfo): ModelSelection {
  return { provider: model.provider, modelId: model.id };
}
export function findModel(
  models: readonly ModelInfo[] | undefined,
  wanted: ModelSelection | null | undefined,
) {
  return wanted
    ? models?.find(
        (m) => m.provider === wanted.provider && m.id === wanted.modelId,
      )
    : undefined;
}
/** The models a picker offers: the enabled ones, plus the current choice so a disabled one stays visible. */
export function pickable(
  models: readonly ModelInfo[],
  current: ModelInfo | undefined,
) {
  return models.filter(
    (m) =>
      m.enabled ||
      (current && m.provider === current.provider && m.id === current.id),
  );
}
/** Match pi-ai: next supported level at or above the request, then the highest below it. */
export function clampThinking(
  supported: readonly ThinkingLevel[],
  requested: ThinkingLevel,
): ThinkingLevel {
  if (supported.includes(requested)) return requested;
  const index = THINKING_LEVELS.indexOf(requested);
  return (
    THINKING_LEVELS.slice(index).find((level) => supported.includes(level)) ??
    THINKING_LEVELS.slice(0, index)
      .reverse()
      .find((level) => supported.includes(level)) ??
    "off"
  );
}
/** What the composer shows and sends. Never picks a model the owner did not choose. */
export function resolveChoice(input: {
  models: readonly ModelInfo[] | undefined;
  requested: ModelSelection | null | undefined;
  thinking: ThinkingLevel | null | undefined;
}): {
  model: ModelInfo | undefined;
  missing: ModelSelection | undefined;
  thinking: ThinkingLevel | null;
  levels: readonly ThinkingLevel[];
} {
  const model = findModel(input.models, input.requested);
  const levels = model?.thinkingLevels ?? [];
  return {
    model,
    missing: !model && input.requested ? input.requested : undefined,
    thinking: !model
      ? null
      : levels.length === 1 && levels[0] === "off"
        ? "off"
        : input.thinking != null
          ? clampThinking(levels, input.thinking)
          : null,
    levels,
  };
}
export function nextItem<T>(items: readonly T[], current: T): T | undefined {
  return items[(items.indexOf(current) + 1) % items.length];
}
