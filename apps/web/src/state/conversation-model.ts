import type { ChatMeta } from "@alex/app/v1";
import type { ModelSelection, ThinkingLevel } from "@plugins/settings/contract";
import { action, createMemo, createOptimistic, until } from "solid-js";
import type { Toaster } from "@/components/ui/toast";
import type { AppData } from "@/data/app-data";
import type { Conversation } from "@/data/chat";
import { errorText } from "@/lib/errors";
import { contextUsage } from "./context-usage";
import {
  clampThinking,
  rememberedThinking,
  rememberThinking,
  sameModel,
  selectionOf,
  type ModelChoice,
} from "./model-choice";

/** How long a model choice stays shown waiting for the conversation's own meta to echo it. */
const ECHO_MS = 5000;

/**
 * An open conversation's model: the one its meta names, or the owner's pick while the change is on its way. `usage`
 * is the current branch's context against that model's window; undefined until both are known.
 */
export function createConversationModel(
  data: AppData,
  chat: Pick<Conversation, "configure" | "meta" | "branch">,
  toaster: Toaster,
) {
  const [chosen, setChosen] = createOptimistic<
    { model: ModelSelection; thinking: ThinkingLevel } | undefined
  >(undefined);
  const configure = action(function* (
    model: ModelSelection,
    thinking: ThinkingLevel,
  ) {
    setChosen({ model, thinking });
    try {
      const meta: ChatMeta = yield chat.configure({ model, thinking });
      const said = (value: ChatMeta | undefined) =>
        !!value &&
        value.model.provider === model.provider &&
        value.model.modelId === model.modelId &&
        value.thinking === thinking;
      // The answer says the change landed; keep showing it until the watched meta says so too, briefly.
      if (said(meta))
        yield until(() => said(chat.meta()), {
          timeout: ECHO_MS,
        }).catch(() => {});
    } catch (reason) {
      toaster(`Couldn't change the model. ${errorText(reason)}`, {
        duration: 5000,
      });
    }
  });
  const requested = () => {
    const pick = chosen();
    if (pick) return pick;
    const meta = chat.meta();
    return meta ? { model: meta.model, thinking: meta.thinking } : undefined;
  };
  const model = createMemo(() => {
    const want = requested()?.model;
    return want
      ? data.providers.models()?.find((info) => sameModel(info, want))
      : undefined;
  });
  const models: ModelChoice = {
    models: () => data.providers.models(),
    model,
    thinking: () => {
      const info = model();
      const want = requested()?.thinking;
      return info && want ? clampThinking(info.thinkingLevels, want) : null;
    },
    levelFor: (info) => {
      const now = model();
      const want = requested()?.thinking;
      return now && want && sameModel(info, selectionOf(now))
        ? clampThinking(info.thinkingLevels, want)
        : rememberedThinking(info, data.settings.values());
    },
    choose(selection, level) {
      const info = data.providers
        .models()
        ?.find((m) => sameModel(m, selection));
      const thinking =
        level ??
        (info ? rememberedThinking(info, data.settings.values()) : "medium");
      void configure(selection, thinking);
      if (level !== undefined) rememberThinking(data, info, level);
    },
  };
  const usage = createMemo(() => {
    const tokens = chat.branch.contextTokens();
    const window = model()?.contextWindow;
    if (tokens === undefined || !window) return undefined;
    return contextUsage(
      tokens,
      window,
      data.settings.values()?.compaction ?? true,
    );
  });
  return { requested, model, models, usage };
}
