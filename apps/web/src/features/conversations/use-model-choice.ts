import { useState } from "react";
import type { ModelSelection } from "@plugins/settings/contract";
import type { ThinkingLevel } from "@plugins/settings/contract";
import { useProviders } from "@/features/providers/use-providers";
import {
  clampThinking,
  findModel,
  resolveChoice,
  nextItem,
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
  const { providers, models, settings, providersError, reload } =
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
  function setModel(next: ModelSelection) {
    // Keep the chosen level, clamped to the new model; a blank level stays blank.
    const level =
      requestedThinking == null
        ? undefined
        : clampThinking(
            findModel(models, next)?.thinkingLevels ?? [],
            requestedThinking,
          );
    if (existing) {
      const change = { model: next, ...(level ? { thinking: level } : {}) };
      guess(change, () => active.configure(change));
    } else {
      setChosen(next);
      setChosenThinking(level);
    }
  }
  function setThinking(next: ThinkingLevel) {
    if (existing)
      guess({ thinking: next }, () => active.configure({ thinking: next }));
    else setChosenThinking(next);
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
      const next =
        thinking === null
          ? thinkingLevels.find((level) => level !== "off")
          : nextItem(thinkingLevels, thinking);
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
