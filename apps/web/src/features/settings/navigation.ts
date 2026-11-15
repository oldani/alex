import { createContext, useContext } from "react";

export const SETTINGS_SECTIONS = [
  "general",
  "providers",
  "projects",
  "devices",
] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

/** A page in the settings stack. The root lists the sections; it exists only on narrow screens. */
export type SettingsRoute =
  | { kind: "root" }
  | { kind: "section"; id: SettingsSection }
  | { kind: "provider"; id: string }
  | { kind: "sign-in"; provider: string; loginId: string }
  | { kind: "device"; id: string }
  | { kind: "add-device" };

export type SettingsNav = {
  /** Slides `route` in on top, titled `title` in its header and its child's back button. */
  push(route: SettingsRoute, title: string): void;
  /** Slides the top page out. */
  pop(): void;
  /** Swaps the top page's route without animating, as when a sign-in restarts. */
  replace(route: SettingsRoute): void;
  /** Hides `keys` at once and runs `commit` once the undo window passes. */
  defer(text: string, keys: string[], commit: () => unknown): void;
  /** Whether `key` is waiting out its undo window. */
  hidden(key: string): boolean;
};

export const SettingsNavContext = createContext<SettingsNav | null>(null);

export function useSettingsNav() {
  const nav = useContext(SettingsNavContext);
  if (!nav) throw new Error("SettingsNavContext is missing");
  return nav;
}
