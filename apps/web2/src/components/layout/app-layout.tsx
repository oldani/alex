import { useLocation, useNavigate, useSearchParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createMemo, Show, useContext } from "solid-js";
import { AddProjectDialog } from "@/components/add-project/add-project-dialog";
import { SettingsDialog } from "@/components/settings/settings-dialog";
import { ConversationSidebar } from "@/components/sidebar/conversation-sidebar";
import { SidePanel } from "@/components/side-panel/side-panel";
import {
  Drawer,
  DrawerContent,
  DrawerHandle,
  DrawerTitle,
} from "@/components/ui/drawer";
import {
  Resizable,
  ResizableHandle,
  ResizablePanel,
} from "@/components/ui/resizable";
import { createToaster, ToastRegion } from "@/components/ui/toast";
import { createResizableController } from "@ui-sdk/solid/resizable";
import { useShortcut } from "@ui-sdk/solid/shortcuts";
import { AppDataContext } from "@/data/app-data";
import { createMediaQuery, PHONE_QUERY } from "@/lib/media";
import { AppStateContext, createAppState } from "@/state/app-state";
import { ConnectionBanner } from "./connection-banner";
import { LayoutContext, type Layout } from "./layout-context";
import { TopBar } from "./top-bar";

const PANEL_SIZE = "22rem";

/** The router root: the sidebar, the main column (top bar and route) and the side panel. */
export function AppLayout(props: { children?: JSX.Element }) {
  const data = useContext(AppDataContext);
  const [search] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const state = createAppState(data, createToaster(), {
    get: () => {
      const value = search.project;
      return typeof value === "string" ? value : undefined;
    },
    set: (value) =>
      navigate(`/?project=${encodeURIComponent(value ?? "none")}`, {
        replace: location.pathname === "/",
      }),
  });
  const { store, setStore } = state;
  const closeDrawers = () =>
    setStore((s) => {
      s.ui.drawer = null;
    });
  const isPhone = createMediaQuery(PHONE_QUERY, closeDrawers);

  const layout: Layout = {
    isPhone,
    sidebarOpen: () =>
      isPhone() ? store.ui.drawer === "sidebar" : store.ui.sidebarOpen,
    panelOpen: () =>
      isPhone() ? store.ui.drawer === "panel" : store.ui.panelOpen,
    toggleSidebar: () =>
      setStore((s) => {
        if (isPhone())
          s.ui.drawer = s.ui.drawer === "sidebar" ? null : "sidebar";
        else s.ui.sidebarOpen = !s.ui.sidebarOpen;
      }),
    togglePanel: () =>
      setStore((s) => {
        if (isPhone()) s.ui.drawer = s.ui.drawer === "panel" ? null : "panel";
        else s.ui.panelOpen = !s.ui.panelOpen;
      }),
    closeSidebarOnPhone: () => {
      if (isPhone()) closeDrawers();
    },
  };

  const conversationId = createMemo(
    () => /^\/c\/([^/]+)/.exec(location.pathname)?.[1],
  );
  const row = data.conversations.useRow(conversationId);
  const title = () =>
    conversationId() ? (row()?.title ?? "") : "New conversation";
  const resizer = createResizableController();
  useShortcut("mod+,", () => state.openSettings("general", { instant: true }), {
    description: "Open Settings",
    allowInInput: true,
  });
  useShortcut("mod+shift+n", () => state.openAddProject({ instant: true }), {
    description: "Add project",
    allowInInput: true,
  });

  const drawerOpen = (which: "sidebar" | "panel") => (open: boolean) =>
    setStore((s) => {
      s.ui.drawer = open ? which : s.ui.drawer === which ? null : s.ui.drawer;
    });

  return (
    <LayoutContext value={layout}>
      <AppStateContext value={state}>
        <div class="flex h-dvh overflow-hidden bg-background text-foreground">
          <Show
            when={!isPhone()}
            fallback={
              <Drawer
                side="start"
                open={store.ui.drawer === "sidebar"}
                onOpenChange={drawerOpen("sidebar")}
              >
                <DrawerContent class="h-full w-72" finalFocus="#toggle-sidebar">
                  <DrawerTitle class="sr-only">Conversations</DrawerTitle>
                  <aside
                    aria-label="Conversations"
                    class="flex min-h-0 flex-1 flex-col"
                  >
                    <ConversationSidebar />
                  </aside>
                </DrawerContent>
              </Drawer>
            }
          >
            <Show when={store.ui.sidebarOpen}>
              <aside
                aria-label="Conversations"
                class="flex w-64 shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground"
              >
                <ConversationSidebar />
              </aside>
            </Show>
          </Show>
          <Resizable controller={resizer} class="flex min-w-0 flex-1">
            <ResizablePanel id="main" class="flex min-w-0 flex-col">
              <TopBar title={title()} />
              <main class="flex min-h-0 flex-1 flex-col">{props.children}</main>
            </ResizablePanel>
            <Show when={!isPhone() && store.ui.panelOpen}>
              <ResizableHandle
                aria-label="Resize files and changes"
                onDblClick={() => resizer.resize("panel", PANEL_SIZE)}
              />
              <ResizablePanel
                id="panel"
                defaultSize={PANEL_SIZE}
                minSize="18rem"
                maxSize="56rem"
                class="flex min-w-0 flex-col bg-sidebar text-sidebar-foreground"
              >
                <aside
                  aria-label="Files and changes"
                  class="flex min-h-0 flex-1 flex-col"
                >
                  <SidePanel conversationId={conversationId()} />
                </aside>
              </ResizablePanel>
            </Show>
          </Resizable>
          <Show when={isPhone()}>
            <Drawer
              side="bottom"
              open={store.ui.drawer === "panel"}
              onOpenChange={drawerOpen("panel")}
            >
              <DrawerContent class="h-7/8 w-full" finalFocus="#toggle-panel">
                <DrawerHandle aria-label="Resize files and changes" />
                <DrawerTitle class="sr-only">Files and changes</DrawerTitle>
                <aside
                  aria-label="Files and changes"
                  class="flex min-h-0 flex-1 flex-col"
                >
                  <SidePanel conversationId={conversationId()} />
                </aside>
              </DrawerContent>
            </Drawer>
          </Show>
        </div>
        <AddProjectDialog />
        <SettingsDialog />
        <ConnectionBanner />
        <ToastRegion toaster={state.toaster} />
      </AppStateContext>
    </LayoutContext>
  );
}
