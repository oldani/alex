import { createContext, createMemo, createSignal, untrack } from "solid-js";
import type { ComposerApi } from "@/components/composer/composer";
import type { Toaster } from "@/components/ui/toast";
import type { AppData } from "@/data/app-data";
import { createClock } from "@/lib/time";
import {
  createConversationMemory,
  createConversationState,
} from "./conversation";
import { createDialogs } from "./dialogs";
import { createLayout } from "./layout";
import { createNewConversationDraft } from "./new-conversation-draft";
import { createProjectChoice, type ProjectParam } from "./project";
import { createRegistry } from "./registry";
import { createRightPanel } from "./right-panel";
import { createSidebarGroups } from "./sidebar";
import { createUiMemory } from "./ui-memory";

/**
 * The page's screen state, put together from its modules. Each module owns its own store and changes only through
 * its named operations.
 */
export function createAppState(
  data: AppData,
  toaster: Toaster,
  param: ProjectParam,
  /** Where the page is, and going somewhere else. */
  route: { at: () => string; go: (path: string) => void },
) {
  const choice = createProjectChoice(data, param);
  /** Unsent messages, composer texts and preview comments, for the page's life. */
  const memory = createConversationMemory();
  const layout = createLayout();
  const dialogs = createDialogs({ closeDrawers: layout.closeDrawers });
  const draft = createNewConversationDraft({
    data,
    project: choice.project,
    selectProject: choice.select,
    checkout: choice.checkout,
    previews: memory.previews,
    route,
    openProviders: () => dialogs.openSettings("providers"),
  });
  const conversationId = createMemo(
    () => /^\/c\/([^/]+)/.exec(route.at())?.[1],
  );
  /** The routed conversation, while this page is still creating it. */
  const starting = () => draft.starting(conversationId());
  /**
   * The routed conversation's state, once it exists: made anew for each conversation, and disposed with every hold
   * and late callback when the owner leaves it. A conversation still starting has none: it has no worker to hold yet.
   */
  const conversation = createMemo(() => {
    const id = conversationId();
    if (!id || draft.starting(id)) return undefined;
    // Built untracked: only the routed ID and its start make a new one, never what its state reads.
    return untrack(() =>
      createConversationState({ data, memory, toaster, id }),
    );
  });
  const ui = createUiMemory();
  const composer = createRegistry<ComposerApi>();
  const projectPicker = createRegistry<(event?: Event) => void>();
  /** A search hit to show: the conversation, its branch and the entry. */
  const [hit, setHit] = createSignal<
    { conversation: string; branch: number; entry: number } | undefined
  >(undefined);

  return {
    data,
    toaster,
    now: createClock(),
    memory,
    groups: createSidebarGroups(data),
    project: choice.project,
    selectProject: choice.select,
    /** The selected project's checkout, unwatched. */
    checkout: choice.checkout,
    draft,
    route: { conversationId, starting },
    conversation,
    layout,
    panel: createRightPanel({
      layout,
      route: { conversationId, starting: () => !!starting() },
    }),
    dialogs,
    search: {
      hit,
      show: (value: { conversation: string; branch: number; entry: number }) =>
        setHit(value),
      done: () => setHit(undefined),
    },
    sections: ui.sections,
    tree: ui.tree,
    firstLoad: ui.firstLoad,
    endFirstLoad: ui.endFirstLoad,
    composer: {
      register: composer.register,
      focus: () => queueMicrotask(() => composer.get()?.focus()),
      /** `event`: what opened it, such as a shortcut's key, so a keyboard open doesn't animate. */
      openModels: (event?: Event) => composer.get()?.openModels(event),
    },
    /** The new-conversation screen's project picker, while that screen is shown. */
    projectPicker: {
      register: projectPicker.register,
      open: (event?: Event) => projectPicker.get()?.(event),
    },
    /** A fresh new conversation: the draft starts over. */
    newConversation: () => draft.reset(),
  };
}

export type AppState = ReturnType<typeof createAppState>;

export const AppStateContext = createContext<AppState>();
