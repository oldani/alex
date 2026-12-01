import { createStore } from "solid-js";
import { createMediaQuery, PHONE_QUERY } from "@/lib/media";

export type Drawer = "sidebar" | "panel";

/**
 * The frame's two side columns. On desktop each opens and closes on its own; on a phone they are drawers, and opening
 * one closes the other. Crossing the phone breakpoint closes the drawers.
 */
export function createLayout() {
  const [frame, setFrame] = createStore<{
    sidebarOpen: boolean;
    panelOpen: boolean;
    drawer: Drawer | null;
  }>({ sidebarOpen: true, panelOpen: true, drawer: null });
  const setDrawer = (drawer: Drawer | null) =>
    setFrame((f) => {
      f.drawer = drawer;
    });
  const isPhone = createMediaQuery(PHONE_QUERY, () => setDrawer(null));
  return {
    isPhone,
    sidebarOpen: () =>
      isPhone() ? frame.drawer === "sidebar" : frame.sidebarOpen,
    /** The right column, or its drawer on a phone. */
    panelOpen: () => (isPhone() ? frame.drawer === "panel" : frame.panelOpen),
    toggleSidebar() {
      if (isPhone()) setDrawer(frame.drawer === "sidebar" ? null : "sidebar");
      else
        setFrame((f) => {
          f.sidebarOpen = !f.sidebarOpen;
        });
    },
    openPanel() {
      if (isPhone()) setDrawer("panel");
      else
        setFrame((f) => {
          f.panelOpen = true;
        });
    },
    closePanel() {
      if (!isPhone())
        setFrame((f) => {
          f.panelOpen = false;
        });
      else if (frame.drawer === "panel") setDrawer(null);
    },
    /** The desktop column, whatever the screen: what a history entry keeps. */
    columnOpen: () => frame.panelOpen,
    setColumnOpen: (open: boolean) =>
      setFrame((f) => {
        f.panelOpen = open;
      }),
    /** A drawer's own open state changed, as its dismissal reports it. */
    setDrawerOpen(drawer: Drawer, open: boolean) {
      if (open) setDrawer(drawer);
      else if (frame.drawer === drawer) setDrawer(null);
    },
    closeDrawers: () => setDrawer(null),
    closeSidebarOnPhone() {
      if (isPhone()) setDrawer(null);
    },
  };
}

export type Layout = ReturnType<typeof createLayout>;
