import { createContext } from "solid-js";

/** The frame's open columns and drawers, and whether the page is phone-sized. */
export type Layout = {
  isPhone(): boolean;
  sidebarOpen(): boolean;
  panelOpen(): boolean;
  toggleSidebar(): void;
  togglePanel(): void;
  closeSidebarOnPhone(): void;
};

export const LayoutContext = createContext<Layout>();
