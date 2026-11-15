import { useState } from "react";
import type { ModelInfo } from "@plugins/providers/contract";
import type { ModelSelection, ThinkingLevel } from "@plugins/settings/contract";
import { useProviders } from "@/features/providers/use-providers";
import {
  clampThinking,
  findModel,
  resolveChoice,
  nextItem,
  pickable,
  selection,
} from "@/features/providers/model-selection";
import type { ConfigureChange } from "@plugins/chat/contract";
import { useOptimisticCall } from "@/lib/optimistic";
import type { ActiveConversation } from "./use-active-conversation";

/**
 * The model and thinking level for the composer. A new conversation keeps a local choice seeded from
 * settings; an existing one shows its own and changes it with `PATCH` (applying from the next request).
 */
export function useModelChoice(active: ActiveConversation) {
  const { providers, models, settings, patchSettings, providersError, reload } =
    useProviders();
  const [chosen, setChosen] = useState<ModelSelection>();
  const [chosenThinking, setChosenThinking] = useState<ThinkingLevel>();
  const existing = active.id !== undefined;
  // The conversation's model and thinking, with this page's change shown while its configure call runs.
  const [current, guess] = useOptimisticCall(
    { model: active.model, thinking: active.thinking },
    (value, change: ConfigureChange) => ({ ...value, ...change }),
    active.fail,
  );
  const requested = existing
    ? current.model
    : (chosen ?? settings?.defaultModel ?? undefined);
  const requestedThinking = existing
    ? current.thinking
    : (chosenThinking ?? settings?.defaultThinking);
  const {
    model: selectedModel,
    missing,
    thinking,
    levels: thinkingLevels,
  } = resolveChoice({ models, requested, thinking: requestedThinking });
  const model = selectedModel ? selection(selectedModel) : null;
  const memory = settings?.thinkingByModel ?? [];
  /** The model's last-used level, else the current one (seeded from the default), else medium; clamped. */
  function thinkingFor(info: ModelInfo): ThinkingLevel {
    const saved = memory.find(
      (m) => m.provider === info.provider && m.modelId === info.id,
    )?.thinking;
    return clampThinking(
      info.thinkingLevels,
      saved ?? requestedThinking ?? "medium",
    );
  }
  // Unset only until a model is known; the picker always shows a level for one.
  const shownThinking =
    thinking ?? (selectedModel ? thinkingFor(selectedModel) : null);
  function remember(info: ModelInfo | undefined, level: ThinkingLevel) {
    if (!info?.thinkingLevels.some((l) => l !== "off")) return;
    const others = memory.filter(
      (m) => m.provider !== info.provider || m.modelId !== info.id,
    );
    if (others.length < memory.length && thinkingFor(info) === level) return;
    patchSettings({
      thinkingByModel: [
        ...others,
        { provider: info.provider, modelId: info.id, thinking: level },
      ],
    });
  }
  /** Picks a model with its remembered level, or with `level` when the picker set one. */
  function choose(next: ModelSelection, level?: ThinkingLevel) {
    const info = findModel(models, next);
    const thinking = level ?? (info ? thinkingFor(info) : undefined);
    if (existing) {
      const change = { model: next, ...(thinking ? { thinking } : {}) };
      guess(change, () => active.configure(change));
    } else {
      setChosen(next);
      setChosenThinking(thinking);
    }
    if (thinking) remember(info, thinking);
  }
  function setThinking(next: ThinkingLevel) {
    if (existing)
      guess({ thinking: next }, () => active.configure({ thinking: next }));
    else setChosenThinking(next);
    remember(selectedModel, next);
  }
  return {
    models: models ?? [],
    modelsLoading: models === undefined,
    modelsError: providersError,
    reloadModels: reload,
    model,
    selectedModel,
    /** The unavailable requested model, named for the owner. */
    missing: missing && {
      providerName:
        providers?.find((p) => p.id === missing.provider)?.name ??
        missing.provider,
      modelId: missing.modelId,
    },
    choose,
    thinkingFor,
    /** The next model the picker offers; leaving a disabled current choice drops it from the cycle. */
    cycleModel() {
      const offered = models && pickable(models, selectedModel);
      const next =
        offered &&
        (selectedModel ? nextItem(offered, selectedModel) : offered[0]);
      if (next) choose(selection(next));
    },
    thinking: shownThinking,
    thinkingLevels,
    setThinking,
    cycleThinking() {
      const next =
        shownThinking === null
          ? thinkingLevels.find((level) => level !== "off")
          : nextItem(thinkingLevels, shownThinking);
      if (next) setThinking(next);
    },
    /** Forget the local choice, for a fresh draft. */
    reset() {
      setChosen(undefined);
      setChosenThinking(undefined);
    },
  };
}
export type ModelChoice = ReturnType<typeof useModelChoice>;
