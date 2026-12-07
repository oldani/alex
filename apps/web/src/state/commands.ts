import type { AppState } from "./app-state";

/** One thing the owner can do from anywhere: by its keys, or from the command palette. */
export type AppCommand = {
  id: string;
  label: string;
  /** ui-sdk shortcut keys (`mod+k`); `null` for the palette only. */
  keys: string | null;
  /** More keys for the same command, like a browser-safe alternative. */
  alsoKeys?: string;
  enabled: () => boolean;
  /** `event`: the key that ran it, if a shortcut did. */
  run: (event?: Event) => void;
  /** Listed in the palette. */
  palette: boolean;
};

/**
 * Every app-wide command. The layout registers their keys; the palette lists them. Keys run while a field has focus
 * only with a modifier, which ui-sdk's shortcuts require anyway.
 */
export function createCommands(options: {
  state: AppState;
  /** The conversation on screen, or `undefined` on `/`. */
  open: () => string | undefined;
  go: (path: string) => void;
}): AppCommand[] {
  const { state, open, go } = options;
  /** The open conversation's state, once it exists. */
  const conversation = state.conversation;
  const inConversation = () => open() !== undefined;
  const rows = () => [
    ...state.groups().attention,
    ...state.groups().working,
    ...state.groups().settled,
  ];
  const step = (delta: 1 | -1) => {
    const list = rows();
    if (!list.length) return;
    const at = list.findIndex((entry) => entry.row.id === open());
    const next = at < 0 ? (delta > 0 ? 0 : list.length - 1) : at + delta;
    const target = list[(next + list.length) % list.length];
    if (target) go(`/c/${target.row.id}`);
  };
  const command = (
    id: string,
    label: string,
    keys: string | null,
    run: (event?: Event) => void,
    enabled: () => boolean = () => true,
    extra: Partial<AppCommand> = {},
  ): AppCommand => ({ id, label, keys, run, enabled, palette: true, ...extra });
  return [
    command(
      "new",
      "New conversation",
      "mod+shift+o",
      () => {
        state.newConversation();
        go("/");
        state.layout.closeSidebarOnPhone();
        state.composer.focus();
      },
      undefined,
      // Browsers keep ⌘N for a new window where they can; ⌘⇧O always works.
      { alsoKeys: "mod+n" },
    ),
    command("palette", "Command palette", "mod+k", () =>
      state.dialogs.openPalette({ instant: true }),
    ),
    command("sidebar", "Toggle sidebar", "mod+b", () =>
      state.layout.toggleSidebar(),
    ),
    command("composer", "Focus the composer", "mod+l", () =>
      state.composer.focus(),
    ),
    command("previous", "Previous conversation", "alt+arrowup", () => step(-1)),
    command("next", "Next conversation", "alt+arrowdown", () => step(1)),
    command(
      "project",
      "Choose a project",
      "mod+shift+p",
      (event) => state.projectPicker.open(event),
      () => !inConversation(),
    ),
    command("model", "Choose a model and thinking", "mod+shift+m", (event) =>
      state.composer.openModels(event),
    ),
    command("thinking", "Expand or collapse thinking", "mod+shift+h", () => {
      const values = state.data.settings.values();
      if (values)
        void state.data.settings
          .set({ key: "showThinking", value: !values.showThinking })
          .catch(() => {});
    }),
    command(
      "activity",
      "Show activity",
      "mod+shift+a",
      () => state.panel.show({ kind: "activity" }),
      inConversation,
    ),
    command(
      "stop",
      "Stop the run",
      null,
      () => void conversation()?.stop(),
      () => !!conversation()?.running(),
    ),
    command(
      "settle",
      "Settle or reopen the conversation",
      "mod+shift+enter",
      () => {
        const open = conversation();
        if (open) void state.settle(open.id, !open.settled());
      },
      () => conversation()?.running() === false,
    ),
    command(
      "branches",
      "Branches",
      null,
      () => state.dialogs.openBranches(),
      inConversation,
    ),
    command(
      "reviews",
      "Reviews",
      null,
      () => state.panel.show({ kind: "reviews" }),
      () => conversation()?.review() === null,
    ),
    command("files", "Files", null, () => state.panel.show({ kind: "files" })),
    command("changes", "Changes", null, () =>
      state.panel.show({ kind: "changes" }),
    ),
    command("add-project", "Add project", "mod+shift+n", () =>
      state.dialogs.openAddProject({ instant: true }),
    ),
    command("settings", "Settings", "mod+,", () =>
      state.dialogs.openSettings(null, { instant: true }),
    ),
    ...Array.from({ length: 9 }, (_, index) =>
      command(
        `waiting-${index + 1}`,
        `Open waiting conversation ${index + 1}`,
        `mod+${index + 1}`,
        () => {
          const entry = state.groups().attention[index];
          if (entry) go(`/c/${entry.row.id}`);
        },
        () => state.groups().attention.length > index,
        { palette: false },
      ),
    ),
  ];
}
