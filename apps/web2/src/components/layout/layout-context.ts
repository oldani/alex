import { createContext } from "solid-js";
import type { Aside } from "@/state/app-state";

/** The frame's open columns and drawers, and whether the page is phone-sized. */
export type Layout = {
  isPhone(): boolean;
  sidebarOpen(): boolean;
  panelOpen(): boolean;
  toggleSidebar(): void;
  /** Shows files and changes, or closes them when they're what the right column shows. */
  togglePanel(): void;
  /** Whether the right column is open on a view of this kind. */
  showing(kind: Aside["kind"]): boolean;
  /** Shows `aside`, or closes the right column when it already shows that kind. */
  toggleAside(aside: Aside): void;
  /** Opens the right column (the bottom drawer on phones) on `aside`. */
  showAside(aside: Aside): void;
  closePanel(): void;
  closeSidebarOnPhone(): void;
};

export const LayoutContext = createContext<Layout>();
