import { useEffect, useRef, useState } from "react";
import { Menu } from "lucide-react";
import { Route, Switch } from "wouter";
import { useProviders } from "@/features/providers/use-providers";
import { ConversationHeader } from "@/components/conversation-header";
import { useWorkspace } from "@/features/conversations/use-workspace";
import { useTheme } from "@/features/settings/use-theme";

import {
  createShortcuts,
  ShortcutsContext,
  ShortcutKbd,
  useShortcutHandler,
} from "@/features/shortcuts/shortcuts";
import { SidebarInset, useSidebar } from "@/components/ui/sidebar";
import {
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { ConversationSidebar } from "@/components/conversation-sidebar";
import { FolderBrowser } from "@/components/folder-browser";
import { CommandPalette } from "@/components/command-palette";
import { SettingsModal } from "@/components/settings-modal";
import { NewConversationPage } from "@/pages/new-conversation-page";
import { ConversationPage } from "@/pages/conversation-page";
import { NotFound } from "@/pages/not-found";
import type { Overlay, OverlayBinding } from "@/lib/overlay";

/**
 * The persistent frame around every page: sidebar, header and routes.
 * Also owns what pages can't: the overlays (one open at a time, opened
 * from several places) and the global keyboard shortcuts.
 */
export function Layout() {
  const ws = useWorkspace();
  const { list, active, choice } = ws;
  const { settings, patchSettings } = useProviders();
  const [expandedTools, setExpandedTools] = useState(false);
  const [settingError, setSettingError] = useState("");
  const showThinking = settings?.showThinking ?? false;
  function toggleThinking() {
    setSettingError("");
    void patchSettings({ showThinking: !showThinking }).catch(() =>
      setSettingError("Unable to save thinking visibility. Try again."),
    );
  }
  function toggleTools() {
    setExpandedTools((value) => !value);
  }
  const composer = useRef<HTMLTextAreaElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const theme = useTheme();
  const sidebar = useSidebar();
  const [overlay, setOverlay] = useState<Overlay>("none");
  const [settingsSection, setSettingsSection] = useState<
    "general" | "providers"
  >("general");
  function connectProvider() {
    setSettingsSection("providers");
    open("settings");
  }
  function openSettings() {
    setSettingsSection("general");
    open("settings");
  }
  useEffect(() => {
    if (!sidebar.isMobile) sidebar.setOpenMobile(false);
  }, [sidebar.isMobile, sidebar.setOpenMobile]);
  function closeSidebar() {
    sidebar.setOpenMobile(false);
  }
  // The mobile sidebar is a Sheet; close it so the overlay isn't stacked on it.
  function open(next: Overlay) {
    closeSidebar();
    setOverlay(next);
  }
  function bind(name: Overlay): OverlayBinding {
    return {
      open: overlay === name,
      setOpen: (value) => setOverlay(value ? name : "none"),
    };
  }
  function navigateConversation(delta: 1 | -1) {
    const count = list.visible.length;
    const index = list.visible.findIndex((row) => row.id === active.id);
    // With no conversation selected, ↓ starts at the top and ↑ at the bottom.
    const next = index < 0 ? (delta > 0 ? 0 : count - 1) : index + delta;
    const row = list.visible[(next + count) % count];
    if (row) ws.select(row.id);
  }
  const waiting = list.visible.filter((row) => row.status === "waiting");
  const shortcuts = createShortcuts(
    {
      new: () => {
        ws.newChat();
        closeSidebar();
      },
      palette: () => open("palette"),
      sidebar: sidebar.toggleSidebar,
      composer: () => composer.current?.focus(),
      search: () => {
        if (sidebar.isMobile) sidebar.setOpenMobile(true);
        else sidebar.setOpen(true);
        // Wait for the Sheet to mount; its own initial focus then lands on search.
        requestAnimationFrame(() => searchInput.current?.focus());
      },
      previous: () => navigateConversation(-1),
      next: () => navigateConversation(1),
      project: () => {
        if (!active.conversation) open("project");
      },
      model: choice.cycleModel,
      thinking: choice.cycleThinking,
      showThinking: toggleThinking,
      tools: toggleTools,
      stop: () => {
        void active.stop();
      },
      settle: () => {
        void active.settle();
      },
      add: () => open("folder"),
      theme: theme.toggle,
      waiting: (index) => {
        const conversation = waiting[index];
        if (conversation) ws.select(conversation.id);
      },
    },
    {
      running: active.running,
      hasConversation: Boolean(active.conversation),
      waitingCount: waiting.length,
    },
  );
  useShortcutHandler(shortcuts);
  return (
    <ShortcutsContext.Provider value={shortcuts}>
      <ConversationSidebar
        list={list}
        projects={ws.projects}
        activeId={active.id}
        onSelect={ws.select}
        onNewChat={ws.newChat}
        searchRef={searchInput}
        onNavigate={closeSidebar}
        onOpen={open}
      />
      <SidebarInset className="h-dvh min-w-0 overflow-hidden">
        <header className="safe-top flex min-h-14 shrink-0 items-center justify-between gap-2 border-b px-3">
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Toggle sidebar"
                  onClick={sidebar.toggleSidebar}
                />
              }
            >
              <Menu />
            </TooltipTrigger>
            <TooltipContent>
              Toggle sidebar <ShortcutKbd id="sidebar" />
            </TooltipContent>
          </Tooltip>
          <ConversationHeader
            key={active.id ?? "new"}
            active={active}
            onDeleted={ws.newChat}
            showThinking={showThinking}
            toggleThinking={toggleThinking}
            expandedTools={expandedTools}
            toggleTools={toggleTools}
            resources={ws.resources}
          />
        </header>
        {(ws.error || settingError) && (
          <p role="alert" className="px-3 py-2 text-sm text-destructive">
            {ws.error || settingError}
          </p>
        )}
        <Switch>
          <Route path="/">
            <NewConversationPage
              ws={ws}
              composerRef={composer}
              picker={bind("project")}
              onAddProject={() => open("folder")}
              onConnect={connectProvider}
              onOpenSettings={openSettings}
            />
          </Route>
          <Route path="/c/:conversationId">
            <ConversationPage
              showThinking={showThinking}
              expandedTools={expandedTools}
              ws={ws}
              composerRef={composer}
              onConnect={connectProvider}
              onOpenSettings={openSettings}
            />
          </Route>
          <Route>
            <NotFound message="There's nothing at this address." />
          </Route>
        </Switch>
      </SidebarInset>
      <SettingsModal
        {...bind("settings")}
        section={settingsSection}
        setSection={setSettingsSection}
      />
      <FolderBrowser
        {...bind("folder")}
        selectProject={ws.setProject}
        addProject={ws.addProject}
      />
      <CommandPalette
        {...bind("palette")}
        conversations={list.conversations}
        projects={ws.projects.projects}
        hasConversation={Boolean(active.conversation)}
        onSelectConversation={ws.select}
        onSelectProject={ws.setProject}
      />
    </ShortcutsContext.Provider>
  );
}
