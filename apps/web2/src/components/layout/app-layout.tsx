import { useLocation, useNavigate, useSearchParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createMemo, createSignal, Show, useContext } from "solid-js";
import { AddProjectDialog } from "@/components/add-project/add-project-dialog";
import { BranchTreeDialog } from "@/components/conversation/branch-tree-dialog";
import { ConversationHeader } from "@/components/conversation/conversation-header";
import { CommandPalette } from "@/components/palette/command-palette";
import { SettingsDialog } from "@/components/settings/settings-dialog";
import { ConversationSidebar } from "@/components/sidebar/conversation-sidebar";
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
import { createModal } from "@/lib/modal";
import { AppStateContext, createAppState, type Aside } from "@/state/app-state";
import {
  ConversationContext,
  createConversationState,
} from "@/state/conversation";
import { createCommands } from "@/state/commands";
import { RightPanel } from "./right-panel";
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
  const state = createAppState(
    data,
    createToaster(),
    {
      get: () => {
        const value = search.project;
        return typeof value === "string" ? value : undefined;
      },
      set: (value) =>
        navigate(`/?project=${encodeURIComponent(value ?? "none")}`, {
          replace: location.pathname === "/",
        }),
    },
    {
      at: () => location.pathname,
      go: (path) => navigate(path),
    },
  );
  const closeDrawers = () => state.layout.setDrawer(null);
  const isPhone = createMediaQuery(PHONE_QUERY, closeDrawers);
  const drawer = () => state.layout.drawer();
  const panelShown = () =>
    isPhone() ? drawer() === "panel" : state.layout.panelOpen();
  const openPanel = () => {
    if (isPhone()) state.layout.setDrawer("panel");
    else if (!state.layout.panelOpen()) state.layout.togglePanel();
  };
  /** Closes the right column; it opens on files and changes next time, whatever it showed. */
  const closePanel = () => {
    if (isPhone()) {
      if (drawer() === "panel") state.layout.setDrawer(null);
    } else if (state.layout.panelOpen()) state.layout.togglePanel();
    state.panel.setAside({ kind: "files" });
  };
  /** What the right column shows: a conversation's views only on its page, once it exists. */
  const shownKind = () =>
    conversationId() && !starting() ? state.panel.aside().kind : "files";

  const layout: Layout = {
    isPhone,
    sidebarOpen: () =>
      isPhone() ? drawer() === "sidebar" : state.layout.sidebarOpen(),
    panelOpen: () =>
      isPhone() ? drawer() === "panel" : state.layout.panelOpen(),
    toggleSidebar: () => {
      if (!isPhone()) return state.layout.toggleSidebar();
      state.layout.setDrawer(drawer() === "sidebar" ? null : "sidebar");
    },
    togglePanel: () => {
      if (panelShown() && shownKind() === "files") return closePanel();
      state.panel.setAside({ kind: "files" });
      openPanel();
    },
    showing: (kind: Aside["kind"]) => panelShown() && shownKind() === kind,
    toggleAside: (aside: Aside) => {
      if (panelShown() && shownKind() === aside.kind) return closePanel();
      state.panel.setAside(aside);
      openPanel();
    },
    showAside: (aside: Aside) => {
      state.panel.setAside(aside);
      // Full screen on a phone covers the page instead of the drawer; on desktop it's the right column, restyled.
      if (isPhone() && aside.kind === "artifacts" && aside.full) closeDrawers();
      else openPanel();
    },
    closePanel,
    closeSidebarOnPhone: () => {
      if (isPhone()) closeDrawers();
    },
  };

  const conversationId = createMemo(
    () => /^\/c\/([^/]+)/.exec(location.pathname)?.[1],
  );
  /** The conversation this page is starting: it has no worker to hold until its create answers. */
  const starting = () => {
    return state.draft.starting(conversationId());
  };
  const conversation = createConversationState({
    data,
    memory: state.memory,
    toaster: state.toaster,
    id: () => (starting() ? undefined : conversationId()),
  });
  const title = () =>
    conversationId()
      ? (starting()?.text.split("\n")[0] ??
        conversation.row()?.title ??
        conversation.chat.meta()?.title ??
        "")
      : "New conversation";
  /** An artifact over the whole page: the right column's own element on desktop, so its frame keeps its page. */
  const fullScreen = () => {
    const aside = state.panel.aside();
    return (
      shownKind() === "artifacts" &&
      aside.kind === "artifacts" &&
      !!aside.full &&
      !!aside.id
    );
  };
  const [columnAside, setColumnAside] = createSignal<HTMLElement>();
  const [phoneAside, setPhoneAside] = createSignal<HTMLElement>();
  createModal(columnAside, () => !isPhone() && fullScreen());
  createModal(phoneAside, () => isPhone() && fullScreen());
  const fullClass =
    "fixed inset-0 z-50 bg-background text-foreground pt-safe pb-safe outline-none";
  const resizer = createResizableController();
  const commands = createCommands({
    state,
    layout,
    conversation,
    open: conversationId,
    go: (path) => navigate(path),
  });
  for (const command of commands)
    for (const keys of [command.keys, command.alsoKeys])
      if (keys)
        useShortcut(keys, (event) => command.run(event), {
          description: command.label,
          allowInInput: true,
          when: () => command.enabled(),
        });

  const drawerOpen = (which: "sidebar" | "panel") => (open: boolean) => {
    if (open) state.layout.setDrawer(which);
    else if (drawer() === which) state.layout.setDrawer(null);
  };

  return (
    <LayoutContext value={layout}>
      <AppStateContext value={state}>
        <ConversationContext value={conversation}>
          <div class="flex h-dvh overflow-hidden bg-background text-foreground">
            <Show
              when={!isPhone()}
              fallback={
                <Drawer
                  side="start"
                  open={drawer() === "sidebar"}
                  onOpenChange={drawerOpen("sidebar")}
                >
                  <DrawerContent
                    class="h-full w-72"
                    finalFocus="#toggle-sidebar"
                  >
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
              <Show when={state.layout.sidebarOpen()}>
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
                <TopBar title={title()}>
                  <Show when={conversationId() && !starting()}>
                    <ConversationHeader />
                  </Show>
                </TopBar>
                <main class="flex min-h-0 flex-1 flex-col">
                  {props.children}
                </main>
              </ResizablePanel>
              <Show when={!isPhone() && state.layout.panelOpen()}>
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
                    ref={setColumnAside}
                    aria-label={fullScreen() ? "Artifact" : "Files and changes"}
                    role={fullScreen() ? "dialog" : undefined}
                    aria-modal={fullScreen() ? "true" : undefined}
                    tabindex={fullScreen() ? -1 : undefined}
                    class={[
                      "flex min-h-0 flex-1 flex-col",
                      fullScreen() && fullClass,
                    ]}
                  >
                    <RightPanel
                      conversationId={conversationId()}
                      starting={!!starting()}
                    />
                  </aside>
                </ResizablePanel>
              </Show>
            </Resizable>
            <Show when={isPhone()}>
              <Drawer
                side="bottom"
                open={drawer() === "panel"}
                onOpenChange={drawerOpen("panel")}
              >
                <DrawerContent class="h-7/8 w-full" finalFocus="#toggle-panel">
                  <DrawerHandle aria-label="Resize files and changes" />
                  <DrawerTitle class="sr-only">Files and changes</DrawerTitle>
                  <aside
                    aria-label="Files and changes"
                    class="flex min-h-0 flex-1 flex-col"
                  >
                    <RightPanel
                      conversationId={conversationId()}
                      starting={!!starting()}
                    />
                  </aside>
                </DrawerContent>
              </Drawer>
              <Show when={fullScreen()}>
                <aside
                  ref={setPhoneAside}
                  aria-label="Artifact"
                  role="dialog"
                  aria-modal="true"
                  tabindex={-1}
                  class={["flex min-h-0 flex-col", fullClass]}
                >
                  <RightPanel
                    conversationId={conversationId()}
                    starting={!!starting()}
                  />
                </aside>
              </Show>
            </Show>
          </div>
          <AddProjectDialog />
          <SettingsDialog />
          <BranchTreeDialog />
          <CommandPalette commands={commands} />
          <ConnectionBanner />
          <ToastRegion toaster={state.toaster} />
        </ConversationContext>
      </AppStateContext>
    </LayoutContext>
  );
}
