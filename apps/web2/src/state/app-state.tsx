import type { CatalogRow } from "@plugins/conversations/contract";
import type { Project } from "@plugins/projects/contract";
import { createContext, createMemo, createStore } from "solid-js";
import type { PanelView } from "@/components/side-panel/panel-context";
import type { ComposerApi } from "@/components/composer/composer";
import type { Toaster } from "@/components/ui/toast";
import type { AppData } from "@/data/app-data";
import type { CheckoutFiles } from "@/data/checkout";
import { createClock } from "@/lib/time";
import { createConversationMemory } from "./conversation";
import type { ReviewRequest } from "./review-form";
import { createNewConversationDraft } from "./new-conversation-draft";

export type PanelTab = "files" | "changes";
/** What the right column shows: files and changes, a conversation's activity, its reviews, or an artifact. */
export type Aside =
  | { kind: "files" }
  /** `call`: the tool call to show; none lists them all. */
  | { kind: "activity"; call?: string }
  /**
   * `request`: a new review to start, filled in from `/review` in `conversation`, and only there; `at` tells two
   * apart.
   */
  | {
      kind: "reviews";
      request?: ReviewRequest & { conversation: string; at: number };
    }
  /**
   * The list, or artifact `id` at `version` (the latest when absent, following new ones). `full`: the artifact over
   * the whole page instead of beside the conversation.
   */
  | { kind: "artifacts"; id?: string; version?: number; full?: true };
export type SettingsSection =
  | "general"
  | "providers"
  | "projects"
  | "worktrees"
  | "devices";
export type Section = "working" | "settled" | "staged" | "unstaged" | "commits";
export type { Checkout } from "./new-conversation-draft";

/** What the frame shows, kept in page memory. Features change it through the named operations below. */
type Screen = {
  /** The desktop columns. */
  sidebarOpen: boolean;
  panelOpen: boolean;
  /** The phone drawer that's open: opening one closes the other. */
  drawer: "sidebar" | "panel" | null;
  dialog: "settings" | "add-project" | "branches" | "palette" | null;
  /** Opened from the keyboard: it doesn't animate. */
  dialogInstant: boolean;
  settingsSection: SettingsSection;
  tab: PanelTab;
  aside: Aside;
  /** A file or diff to open in the panel of folder `key`, like a comment where it was made. */
  reveal: { key: string; view: PanelView; at: number } | undefined;
  /** A search hit to show: the conversation, its branch and the entry. */
  hit: { conversation: string; branch: number; entry: number } | undefined;
  sections: Record<Section, boolean>;
  /** Open folders in the file tree, per checkout. */
  expanded: Record<string, string[]>;
  firstLoad: boolean;
};

export type Group = "attention" | "working" | "settled";

export type SidebarRow = {
  row: CatalogRow;
  group: Group;
  unread: boolean;
  projectName: string;
};

/** Where the project choice lives: `?project=<id|none>` on the page. */
export type ProjectParam = {
  get(): string | undefined;
  set(value: string | null): void;
};

/** Which group a row belongs to: working beats settled, and everything else needs the owner. */
export function groupOf(row: CatalogRow, working: boolean | undefined): Group {
  if (working) return "working";
  if (row.settled) return "settled";
  return "attention";
}

export function projectName(
  projectId: string | null,
  projects: readonly Project[] | undefined,
) {
  if (projectId === null) return "No project";
  const project = projects?.find((p) => p.id === projectId);
  return project ? project.name : projects ? "Project removed" : "";
}

/** The project a new conversation starts in: the URL's, else the one used last; `null` for none. */
export function chosenProject(
  param: string | undefined,
  projects: readonly Project[] | undefined,
): Project | null | undefined {
  if (param === "none") return null;
  if (!projects) return undefined;
  if (param) return projects.find((p) => p.id === param) ?? null;
  return (
    projects
      .filter((p) => !p.missing)
      .toSorted((a, b) => (b.lastUsedAt ?? 0) - (a.lastUsedAt ?? 0))[0] ?? null
  );
}

export function createAppState(
  data: AppData,
  toaster: Toaster,
  param: ProjectParam,
  /** Where the page is, and going somewhere else. */
  route: { at: () => string; go: (path: string) => void },
) {
  const [screen, setScreen] = createStore<Screen>({
    sidebarOpen: true,
    panelOpen: true,
    drawer: null,
    dialog: null,
    dialogInstant: false,
    settingsSection: "general",
    tab: "changes",
    aside: { kind: "files" },
    reveal: undefined,
    hit: undefined,
    sections: {
      working: false,
      settled: false,
      staged: true,
      unstaged: true,
      commits: true,
    },
    expanded: {},
    firstLoad: true,
  });
  const now = createClock();

  const project = createMemo(() =>
    chosenProject(param.get(), data.projects.projects()),
  );
  const selectProject = (id: string | null) => param.set(id ?? "none");
  /** The project's checkout, without watching: the composer reads its branch. */
  const checkout: CheckoutFiles = data.checkout.useFiles(() => {
    const p = project();
    return p && !p.missing ? { project: p.id, watch: false } : undefined;
  });
  /** Unsent messages, composer texts and preview comments, for the page's life. */
  const memory = createConversationMemory();
  const draft = createNewConversationDraft({
    data,
    project,
    selectProject,
    checkout,
    previews: memory.previews,
    route,
  });

  const rows = createMemo((): SidebarRow[] => {
    const statuses = data.conversations.statuses();
    const projects = data.projects.projects();
    return (data.conversations.list()?.rows ?? []).map((row) => ({
      row,
      group: groupOf(row, statuses?.[row.id]?.working),
      unread: row.lastAnswer > row.readThrough,
      projectName: projectName(row.projectId, projects),
    }));
  });
  const groups = createMemo(() => {
    const result: Record<Group, SidebarRow[]> = {
      attention: [],
      working: [],
      settled: [],
    };
    for (const entry of rows()) result[entry.group].push(entry);
    return result;
  });

  let composer: ComposerApi | undefined;
  let projects: ((event?: Event) => void) | undefined;
  const openSettings = (
    section: SettingsSection = "general",
    options: { instant?: boolean } = {},
  ) =>
    setScreen((s) => {
      s.dialog = "settings";
      s.dialogInstant = !!options.instant;
      s.settingsSection = section;
      s.drawer = null;
    });
  draft.models.openProviders = () => openSettings("providers");

  return {
    data,
    toaster,
    now,
    memory,
    groups,
    project,
    selectProject,
    /** The selected project's checkout, unwatched. */
    checkout,
    draft,
    layout: {
      sidebarOpen: () => screen.sidebarOpen,
      panelOpen: () => screen.panelOpen,
      drawer: () => screen.drawer,
      toggleSidebar: () =>
        setScreen((s) => {
          s.sidebarOpen = !s.sidebarOpen;
        }),
      togglePanel: () =>
        setScreen((s) => {
          s.panelOpen = !s.panelOpen;
        }),
      /** Opens one phone drawer and closes the other, or closes both. */
      setDrawer: (drawer: "sidebar" | "panel" | null) =>
        setScreen((s) => {
          s.drawer = drawer;
        }),
    },
    dialogs: {
      current: () => screen.dialog,
      instant: () => screen.dialogInstant,
      section: () => screen.settingsSection,
      showSection: (section: SettingsSection) =>
        setScreen((s) => {
          s.settingsSection = section;
        }),
      openSettings,
      openAddProject(options: { instant?: boolean } = {}) {
        setScreen((s) => {
          s.dialog = "add-project";
          s.dialogInstant = !!options.instant;
          s.drawer = null;
        });
      },
      openPalette(options: { instant?: boolean } = {}) {
        setScreen((s) => {
          s.dialog = "palette";
          s.dialogInstant = !!options.instant;
          s.drawer = null;
        });
      },
      /** The open conversation's branch tree. */
      openBranches(options: { instant?: boolean } = {}) {
        setScreen((s) => {
          s.dialog = "branches";
          s.dialogInstant = !!options.instant;
          s.drawer = null;
        });
      },
      close() {
        setScreen((s) => {
          s.dialog = null;
        });
      },
    },
    panel: {
      tab: () => screen.tab,
      setTab: (tab: PanelTab) =>
        setScreen((s) => {
          s.tab = tab;
        }),
      aside: () => screen.aside,
      setAside: (aside: Aside) =>
        setScreen((s) => {
          s.aside = aside;
        }),
      /** Opens `view` in the panel of folder `key` (`targetKey`). */
      reveal: (key: string, view: PanelView) =>
        setScreen((s) => {
          s.reveal = { key, view, at: Date.now() };
          s.aside = { kind: "files" };
        }),
      revealed: () => screen.reveal,

      expanded: (key: string) => screen.expanded[key] ?? [],
      setExpanded: (key: string, folders: string[]) =>
        setScreen((s) => {
          s.expanded[key] = folders;
        }),
    },
    search: {
      hit: () => screen.hit,
      show: (hit: { conversation: string; branch: number; entry: number }) =>
        setScreen((s) => {
          s.hit = hit;
        }),
      done: () =>
        setScreen((s) => {
          s.hit = undefined;
        }),
    },
    sections: {
      open: (section: Section) => screen.sections[section],
      setOpen: (section: Section, open: boolean) =>
        setScreen((s) => {
          s.sections[section] = open;
        }),
    },
    firstLoad: () => screen.firstLoad,
    endFirstLoad: () =>
      setScreen((s) => {
        s.firstLoad = false;
      }),
    composer: {
      register(api: ComposerApi | undefined) {
        composer = api;
      },
      focus: () => queueMicrotask(() => composer?.focus()),
      /** `event`: what opened it, such as a shortcut's key, so a keyboard open doesn't animate. */
      openModels: (event?: Event) => composer?.openModels(event),
    },
    /** The new-conversation screen's project picker, while that screen is shown. */
    projectPicker: {
      register(open: ((event?: Event) => void) | undefined) {
        projects = open;
      },
      open: (event?: Event) => projects?.(event),
    },
    /** A fresh new conversation: the draft starts over. */
    newConversation: () => draft.reset(),
  };
}

export type AppState = ReturnType<typeof createAppState>;

export const AppStateContext = createContext<AppState>();
