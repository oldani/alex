import { createContext } from "solid-js";
import type { Aside } from "@/state/app-state";

/** The frame's open columns and drawers, and whether the page is phone-sized. */
export type Layout = {
  isPhone(): boolean;
  sidebarOpen(): boolean;
  panelOpen(): boolean;
  toggleSidebar(): void;
  /** Toggles files and changes; with another view open, shows files and changes instead. */
  togglePanel(): void;
  /** Opens the right column (the bottom drawer on phones) on `aside`. */
  showAside(aside: Aside): void;
  closePanel(): void;
  closeSidebarOnPhone(): void;
};

export const LayoutContext = createContext<Layout>();
