import { createContext, useContext } from "react";

export type SettingsSection =
  | "general"
  | "providers"
  | "projects"
  | "worktrees"
  | "devices";

/** A page opened from a section: one provider, a sign-in, one device, or a new device link. */
export type SettingsDetail =
  | { kind: "provider"; id: string }
  | { kind: "sign-in"; provider: string; loginId: string }
  | { kind: "device"; id: string }
  | { kind: "add-device" };

export type SettingsNav = {
  /** Opens `detail` on top of the current page, with `title` in the header. */
  open(detail: SettingsDetail, title: string): void;
  /** Goes back one page. */
  back(): void;
  /** Swaps the top page, as when a sign-in restarts. */
  replace(detail: SettingsDetail): void;
};

export const SettingsNavContext = createContext<SettingsNav | null>(null);

export function useSettingsNav() {
  const nav = useContext(SettingsNavContext);
  if (!nav) throw new Error("SettingsNavContext is missing");
  return nav;
}
