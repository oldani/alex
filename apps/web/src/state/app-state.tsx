import type { ConversationId } from "@alex/app/v1";
import { createContext, createMemo, untrack } from "solid-js";
import type { ComposerApi } from "@/components/composer/composer";
import type { Toaster } from "@/components/ui/toast";
import type { AppData } from "@/data/app-data";
import { errorText } from "@/lib/errors";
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
import { followHistory } from "./panel-history";
import { createRightPanel } from "./right-panel";
import { createSidebarGroups } from "./sidebar";
import { createTextSize } from "./text-size";
import { createUiMemory } from "./ui-memory";
import { createHandsFree, type VoicePlace } from "./voice/hands-free";

/**
 * The page's screen state, put together from its modules. Each module owns its own store and changes only through
 * its named operations.
 */
export function createAppState(
  data: AppData,
  toaster: Toaster,
  param: ProjectParam,
  /** Where the page is, and going somewhere else. */
  route: {
    /** The path, without the search. */
    at: () => string;
    /** The whole URL: path, search and hash. */
    entry: () => string;
    go: (path: string) => void;
  },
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
    checkout: choice.folder.files,
    previews: memory.previews,
    route,
    openProviders: () => dialogs.openSettings("providers"),
  });
  // The URL's: the server refuses one that isn't a conversation's ID, and the page shows it not found.
  const conversationId = createMemo(
    () => /^\/c\/([^/]+)/.exec(route.at())?.[1] as ConversationId | undefined,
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
  /** Where hands-free runs: the draft on `/`, or the routed conversation while it starts and once it opens. */
  const voicePlace = createMemo((): VoicePlace | undefined => {
    const id = conversationId();
    if (id === undefined)
      return route.at() === "/"
        ? {
            key: draft.nextId(),
            conversation: undefined,
            working: () => false,
            answer: () => undefined,
            failed: () => false,
            disabledReason: draft.disabledReason,
            send: (text) => void draft.submit(text, { comments: false }),
            stop: () => {},
          }
        : undefined;
    if (draft.starting(id))
      return {
        key: id,
        conversation: undefined,
        working: () => true,
        answer: () => undefined,
        failed: () => false,
        disabledReason: () => "Starting the conversation…",
        send: () => {},
        stop: () => {},
      };
    const status = conversation()?.chat.status();
    if (
      !conversation() ||
      conversation()?.row() === null ||
      status === "ended" ||
      (status === "failed" && !conversation()?.chat.meta())
    )
      return undefined;
    return {
      key: id,
      conversation: id,
      working: () => conversation()?.working() ?? false,
      answer: () => {
        const last = conversation()
          ?.items()
          .findLast((item) => item.kind === "text" && item.answer);
        return last?.kind === "text"
          ? { key: last.key, text: last.text }
          : undefined;
      },
      failed: () => !!conversation()?.chat.view()?.docs["pi.live"]?.runFailure,
      disabledReason: () => conversation()?.disabledReason() ?? "",
      send: (text) => conversation()?.send(text, "steer"),
      stop: () => void conversation()?.stop(),
    };
  });
  const voice = createHandsFree({
    place: voicePlace,
    starting: (key) => !!draft.starting(key),
    usePrompt: data.voice.usePrompt,
  });
  const ui = createUiMemory();
  const textSize = createTextSize();
  const panel = createRightPanel({
    layout,
    route: { conversationId, starting: () => !!starting() },
  });
  followHistory(panel, route.entry);
  const composer = createRegistry<ComposerApi>();
  const projectPicker = createRegistry<(event?: Event) => void>();
  const groups = createSidebarGroups(data);

  return {
    data,
    toaster,
    now: createClock(),
    memory,
    groups,
    project: choice.project,
    selectProject: choice.select,
    /** The selected project's checkout, unwatched, with its reads. */
    folder: choice.folder,
    draft,
    /** Hands-free: one microphone session, for the draft or the routed conversation. */
    voice,
    route: { conversationId, starting },
    conversation,
    layout,
    panel,
    dialogs,
    /** This device's text size. */
    textSize,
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
    /**
     * Settles or reopens `id`. Settling the conversation on screen opens the top of Needs you, or a new conversation
     * when nothing there is left, so the owner goes on to what needs them.
     */
    settle: (id: ConversationId, settled: boolean) => {
      if (settled && conversationId() === id) {
        const next = groups().attention.find((entry) => entry.row.id !== id);
        if (next) route.go(`/c/${next.row.id}`);
        else {
          draft.reset();
          route.go("/");
        }
      }
      return data.conversations
        .settle(id, settled)
        .catch((error: unknown) =>
          toaster(errorText(error), { duration: 5000 }),
        );
    },
    /** A fresh new conversation: the draft starts over. */
    newConversation: () => draft.reset(),
  };
}

export type AppState = ReturnType<typeof createAppState>;

export const AppStateContext = createContext<AppState>();
