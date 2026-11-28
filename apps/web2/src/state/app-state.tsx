import type { CatalogRow } from "@plugins/conversations/contract";
import type { Project } from "@plugins/projects/contract";
import { createContext, createMemo, createStore } from "solid-js";
import type { Toaster } from "@/components/ui/toast";
import type { AppData } from "@/data/app-data";
import type { ProjectFilesData } from "@/data/checkout";
import { shortId, uuidv7 } from "@/lib/ids";
import { createClock } from "@/lib/time";
import { gitBranchControl, type GitBranchControl } from "./git-branch-control";
import { createDraftModelChoice } from "./model-choice";

export type PanelTab = "files" | "changes";
export type SettingsSection =
  | "general"
  | "providers"
  | "projects"
  | "worktrees"
  | "devices";
export type Checkout = "current" | "worktree";

export type ScreenStore = {
  nextId: string;
  draft: string;
  checkout: Checkout;
  /** The worktree's base once the owner picked one; until then it follows the checkout's branch. */
  worktreeBase: string | undefined;
  ui: {
    /** The desktop columns. */
    sidebarOpen: boolean;
    panelOpen: boolean;
    /** The phone drawer that's open: opening one closes the other. */
    drawer: "sidebar" | "panel" | null;
    dialog: "settings" | "add-project" | null;
    /** Opened from the keyboard: it doesn't animate. */
    dialogInstant: boolean;
    settingsSection: SettingsSection;
    tab: PanelTab;
    sections: Record<
      "working" | "settled" | "staged" | "unstaged" | "commits",
      boolean
    >;
    /** Open folders in the file tree, per project. */
    expanded: Record<string, string[]>;
    firstLoad: boolean;
  };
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
) {
  const [store, setStore] = createStore<ScreenStore>({
    nextId: uuidv7(),
    draft: "",
    checkout: "current",
    worktreeBase: undefined,
    ui: {
      sidebarOpen: true,
      panelOpen: true,
      drawer: null,
      dialog: null,
      dialogInstant: false,
      settingsSection: "general",
      tab: "changes",
      sections: {
        working: true,
        settled: false,
        staged: true,
        unstaged: true,
        commits: true,
      },
      expanded: {},
      firstLoad: true,
    },
  });
  const now = createClock();
  const models = createDraftModelChoice(data);

  const project = createMemo(() =>
    chosenProject(param.get(), data.projects.projects()),
  );
  /** The project's checkout, without watching: the composer reads its branch. */
  const checkout: ProjectFilesData = data.checkout.useFiles(() => {
    const p = project();
    return p && !p.missing ? { project: p.id, watch: false } : undefined;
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

  const [errors, setErrors] = createStore({ send: "", worktree: "" });
  const worktreeError = () => errors.worktree;

  const worktreeMode = createMemo(
    () => store.checkout === "worktree" && project()?.kind === "git",
  );
  const worktreeBase = createMemo(() => {
    const repo = checkout.repo();
    return store.worktreeBase ?? repo?.branch ?? repo?.head ?? "";
  });
  const worktreeBranch = createMemo(() => `alex/${shortId(store.nextId)}`);

  const branchControl = createMemo((): GitBranchControl | undefined =>
    gitBranchControl({
      project: project() ?? undefined,
      repo: checkout.repo(),
      worktree: worktreeMode(),
      base: worktreeBase(),
      setBase: (name) =>
        setStore((s) => {
          s.worktreeBase = name;
        }),
      baseError: worktreeError(),
      switchBranch: (name) => checkout.switchBranch(name),
    }),
  );

  const disabledReason = createMemo(() => {
    const list = data.providers.models();
    if (list === undefined) return "Loading models…";
    if (list.length === 0) return "Connect a provider to start.";
    const missing = models.missing();
    if (missing) {
      const provider =
        data.providers.statuses()?.find((p) => p.id === missing.provider)
          ?.name ?? missing.provider;
      return `${provider} ${missing.modelId} isn't available. Choose another model.`;
    }
    if (!models.model()) return "Choose a model.";
    if (project()?.missing)
      return "Project folder not found. Choose another project.";
    if (worktreeMode()) {
      if (checkout.repo() === undefined)
        return "Loading the checkout's git branch…";
      if (!worktreeBase()) return "Choose a base branch for the worktree.";
    }
    return "";
  });

  let composer: { focus(): void } | undefined;
  const openSettings = (
    section: SettingsSection = "general",
    options: { instant?: boolean } = {},
  ) =>
    setStore((s) => {
      s.ui.dialog = "settings";
      s.ui.dialogInstant = !!options.instant;
      s.ui.settingsSection = section;
      s.ui.drawer = null;
    });
  models.openProviders = () => openSettings("providers");

  return {
    data,
    toaster,
    registerComposer(api: { focus(): void } | undefined) {
      composer = api;
    },
    focusComposer: () => queueMicrotask(() => composer?.focus()),
    openSettings,
    openAddProject(options: { instant?: boolean } = {}) {
      setStore((s) => {
        s.ui.dialog = "add-project";
        s.ui.dialogInstant = !!options.instant;
        s.ui.drawer = null;
      });
    },
    closeDialog() {
      setStore((s) => {
        s.ui.dialog = null;
      });
    },
    store,
    setStore,
    now,
    models,
    project,
    selectProject: (id: string | null) => param.set(id ?? "none"),
    checkout,
    groups,
    worktreeMode,
    worktreeBase,
    worktreeBranch,
    branchControl,
    disabledReason,
    errors,
    setErrors,
    /** Clears the draft, picks a new ID, and resets the worktree and model choice. */
    newConversation() {
      setStore((s) => {
        s.draft = "";
        s.nextId = uuidv7();
        s.checkout = "current";
        s.worktreeBase = undefined;
      });
      setErrors(() => ({ send: "", worktree: "" }));
      models.reset();
    },
  };
}

export type AppState = ReturnType<typeof createAppState>;

export const AppStateContext = createContext<AppState>();
