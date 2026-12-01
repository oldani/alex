import { THINKING_LEVELS } from "@alex/app/v1";
import type { ModelInfo } from "@plugins/providers/contract";
import type {
  ModelSelection,
  SettingsValues,
  ThinkingLevel,
} from "@plugins/settings/contract";
import { createMemo, createSignal } from "solid-js";
import type { AppData } from "@/data/app-data";

/** What the composer's model picker reads and changes: a draft's choice, a conversation's, or a setting. */
export interface ModelChoice {
  /** Every model the providers offer; `undefined` while they load. */
  models(): readonly ModelInfo[] | undefined;
  model(): ModelInfo | undefined;
  /** The level the model will think at; `null` without a model. */
  thinking(): ThinkingLevel | null;
  /** The level `info` would think at if it were chosen now. */
  levelFor(info: ModelInfo): ThinkingLevel;
  choose(model: ModelSelection, level?: ThinkingLevel): void;
  /** Opens Settings › Providers, for a page with no provider connected. */
  openProviders?(): void;
}

export const sameModel = (info: ModelInfo, selection: ModelSelection) =>
  info.provider === selection.provider && info.id === selection.modelId;

export const selectionOf = (info: ModelInfo): ModelSelection => ({
  provider: info.provider,
  modelId: info.id,
});

export const thinks = (info: ModelInfo) =>
  info.thinkingLevels.some((level) => level !== "off");

/** The next supported level at or above `requested`, else the highest below it, as pi-ai clamps. */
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

/** The level `info` thinks at when nobody chose one here: its last-used level, the default, or medium. */
export function rememberedThinking(
  info: ModelInfo,
  settings: SettingsValues | undefined,
): ThinkingLevel {
  const saved = settings?.thinkingByModel.find((entry) =>
    sameModel(info, entry),
  )?.thinking;
  return clampThinking(
    info.thinkingLevels,
    saved ?? settings?.defaultThinking ?? "medium",
  );
}

/**
 * The model and level a choice resolves to. The model is the one chosen here, else the default; it never picks a model
 * the owner didn't choose. `missing` names a requested model no provider offers.
 */
export function resolveModelChoice(input: {
  models: readonly ModelInfo[] | undefined;
  settings: SettingsValues | undefined;
  chosen: { model?: ModelSelection; thinking?: ThinkingLevel };
}): {
  model: ModelInfo | undefined;
  missing: ModelSelection | undefined;
  thinking: ThinkingLevel | null;
} {
  const requested =
    input.chosen.model ?? input.settings?.defaultModel ?? undefined;
  const model = requested
    ? input.models?.find((info) => sameModel(info, requested))
    : undefined;
  return {
    model,
    missing: !model && requested && input.models ? requested : undefined,
    thinking: !model
      ? null
      : input.chosen.thinking !== undefined
        ? clampThinking(model.thinkingLevels, input.chosen.thinking)
        : rememberedThinking(model, input.settings),
  };
}

/** Writes `thinkingByModel` for `info` only when `level` differs from what it would think at anyway. */
export function rememberThinking(
  data: AppData,
  info: ModelInfo | undefined,
  level: ThinkingLevel,
) {
  const settings = data.settings.values();
  if (!info || !thinks(info) || !settings) return;
  if (rememberedThinking(info, settings) === level) return;
  void data.settings
    .set({
      key: "thinkingByModel",
      value: [
        ...settings.thinkingByModel.filter((entry) => !sameModel(info, entry)),
        { provider: info.provider, modelId: info.id, thinking: level },
      ],
    })
    .catch(() => {});
}

export type DraftModelChoice = ModelChoice & {
  missing(): ModelSelection | undefined;
  reset(): void;
};

/** A new conversation's choice, seeded from settings and kept in the page until it starts. */
export function createDraftModelChoice(
  data: AppData,
  openProviders: () => void,
): DraftModelChoice {
  const [chosen, setChosen] = createSignal<{
    model?: ModelSelection;
    thinking?: ThinkingLevel;
  }>({});
  const resolved = createMemo(() =>
    resolveModelChoice({
      models: data.providers.models(),
      settings: data.settings.values(),
      chosen: chosen(),
    }),
  );
  return {
    models: () => data.providers.models(),
    model: () => resolved().model,
    thinking: () => resolved().thinking,
    missing: () => resolved().missing,
    levelFor: (info) => {
      const now = resolved().model;
      const level = resolved().thinking;
      return now && sameModel(info, selectionOf(now)) && level
        ? level
        : rememberedThinking(info, data.settings.values());
    },
    choose(model, level) {
      setChosen(level === undefined ? { model } : { model, thinking: level });
      if (level !== undefined)
        rememberThinking(
          data,
          data.providers.models()?.find((info) => sameModel(info, model)),
          level,
        );
    },
    reset: () => setChosen({}),
    openProviders,
  };
}
