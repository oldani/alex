import { useState } from "react";
import type { ModelSelection } from "@plugins/settings/contract";
import type { ThinkingLevel } from "@plugins/settings/contract";
import { useProviders } from "@/features/providers/use-providers";
import {
  clampThinking,
  findModel,
  modelKey,
  nextItem,
  selection,
} from "@/features/providers/model-selection";
import type { ActiveConversation } from "./use-active-conversation";

/**
 * The model and thinking level for the composer. A new conversation keeps a local choice seeded from
 * settings; an existing one shows its own and changes it with `PATCH` (applying from the next request).
 */
export function useModelChoice(active: ActiveConversation) {
  const { models, settings, providersError, reload } = useProviders();
  const [chosen, setChosen] = useState<ModelSelection>();
  const [chosenThinking, setChosenThinking] = useState<ThinkingLevel>();
  const existing = active.id !== undefined;
  const requested = existing
    ? active.model
    : (chosen ?? settings?.defaultModel ?? undefined);
  const selectedModel =
    findModel(models, requested) ?? (existing ? undefined : models?.[0]);
  const model = selectedModel ? selection(selectedModel) : (requested ?? null);
  const thinkingLevels = selectedModel?.thinkingLevels ?? [];
  const thinking = clampThinking(
    thinkingLevels,
    (existing ? active.thinking : chosenThinking) ??
      settings?.defaultThinking ??
      "medium",
  );
  function setModel(next: ModelSelection) {
    const level = clampThinking(
      findModel(models, next)?.thinkingLevels ?? [],
      thinking,
    );
    if (existing) void active.update({ model: next, thinking: level });
    else {
      setChosen(next);
      setChosenThinking(level);
    }
  }
  function setThinking(next: ThinkingLevel) {
    if (existing) void active.update({ thinking: next });
    else setChosenThinking(next);
  }
  return {
    models: models ?? [],
    modelsLoading: models === undefined,
    modelsError: providersError,
    reloadModels: reload,
    model,
    selectedModel,
    /** The default model is gone and the composer fell back to another one. */
    fallback:
      !existing &&
      !!requested &&
      !!model &&
      modelKey(requested) !== modelKey(model),
    setModel,
    cycleModel() {
      const next =
        models && (selectedModel ? nextItem(models, selectedModel) : models[0]);
      if (next) setModel(selection(next));
    },
    thinking,
    thinkingLevels,
    setThinking,
    cycleThinking() {
      const next = nextItem(thinkingLevels, thinking);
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
