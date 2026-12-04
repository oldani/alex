import { createStore } from "solid-js";

export type Dialog = "settings" | "add-project" | "branches" | "palette";
export type SettingsSection =
  | "general"
  | "providers"
  | "projects"
  | "worktrees"
  | "mcp"
  | "devices";
type OpenOptions = { instant?: boolean };

/** The one dialog that's open. Opening one closes the phone drawers. */
export function createDialogs(options: { closeDrawers: () => void }) {
  const [open, setOpen] = createStore<{
    dialog: Dialog | null;
    /** Opened from the keyboard: it doesn't animate. */
    instant: boolean;
    section: SettingsSection | null;
  }>({ dialog: null, instant: false, section: null });
  const show = (dialog: Dialog, opened: OpenOptions) => {
    setOpen((o) => {
      o.dialog = dialog;
      o.instant = !!opened.instant;
    });
    options.closeDrawers();
  };
  return {
    current: () => open.dialog,
    instant: () => open.instant,
    section: () => open.section,
    showSection: (section: SettingsSection | null) =>
      setOpen((o) => {
        o.section = section;
      }),
    openSettings(
      section: SettingsSection | null = null,
      opened: OpenOptions = {},
    ) {
      setOpen((o) => {
        o.section = section;
      });
      show("settings", opened);
    },
    openAddProject: (opened: OpenOptions = {}) => show("add-project", opened),
    openPalette: (opened: OpenOptions = {}) => show("palette", opened),
    /** The open conversation's branch tree. */
    openBranches: (opened: OpenOptions = {}) => show("branches", opened),
    close: () =>
      setOpen((o) => {
        o.dialog = null;
      }),
  };
}

export type Dialogs = ReturnType<typeof createDialogs>;
