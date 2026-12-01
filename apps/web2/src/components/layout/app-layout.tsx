import { useLocation, useNavigate, useSearchParams } from "@solidjs/router";
import type { JSX } from "@solidjs/web";
import { createSignal, Show, useContext } from "solid-js";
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
import { createModal } from "@/lib/modal";
import { AppStateContext, createAppState } from "@/state/app-state";
import {
  ConversationContext,
  createConversationState,
} from "@/state/conversation";
import { createCommands } from "@/state/commands";
import { RightPanel } from "./right-panel";
import { ConnectionBanner } from "./connection-banner";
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
  const { layout, panel } = state;
  const conversationId = state.route.conversationId;
  const starting = state.route.starting;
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
  const fullScreen = panel.fullScreen;
  const [columnAside, setColumnAside] = createSignal<HTMLElement>();
  const [phoneAside, setPhoneAside] = createSignal<HTMLElement>();
  createModal(columnAside, () => !layout.isPhone() && fullScreen());
  createModal(phoneAside, () => layout.isPhone() && fullScreen());
  const fullClass =
    "fixed inset-0 z-50 bg-background text-foreground pt-safe pb-safe outline-none";
  const resizer = createResizableController();
  const commands = createCommands({
    state,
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

  return (
    <AppStateContext value={state}>
      <ConversationContext value={conversation}>
        <div class="flex h-dvh overflow-hidden bg-background text-foreground">
          <Show
            when={!layout.isPhone()}
            fallback={
              <Drawer
                side="start"
                open={layout.sidebarOpen()}
                onOpenChange={(open) => layout.setDrawerOpen("sidebar", open)}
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
            <Show when={layout.sidebarOpen()}>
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
              <main class="flex min-h-0 flex-1 flex-col">{props.children}</main>
            </ResizablePanel>
            <Show when={!layout.isPhone() && layout.panelOpen()}>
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
          <Show when={layout.isPhone()}>
            <Drawer
              side="bottom"
              open={layout.panelOpen()}
              onOpenChange={(open) => layout.setDrawerOpen("panel", open)}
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
  );
}
