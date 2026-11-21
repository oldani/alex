import { useEffect, useMemo, useRef, useState } from "react";
import { Menu } from "lucide-react";
import { Route, Switch } from "wouter";
import { usePageState } from "@earendil-works/chord/react";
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
import type { SettingsSection } from "@/features/settings/navigation";
import { NewConversationPage } from "@/pages/new-conversation-page";
import { ConversationPage } from "@/pages/conversation-page";
import { ConversationFilesProvider } from "@/features/files/use-conversation-files";
import { ArtifactsProvider } from "@/features/artifacts/use-artifacts";
import { HandsFreeProvider } from "@/features/voice/hands-free-provider";
import { PanelButtons } from "@/features/files/panel-buttons";
import { isFilesView, usePanel } from "@/lib/panel";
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
  const { settings, patchSettings, saveError } = useProviders();
  const [expandedTools, setExpandedTools] = useState(false);
  const showThinking = settings?.showThinking ?? false;
  function toggleThinking() {
    patchSettings({ showThinking: !showThinking });
  }
  function toggleTools() {
    setExpandedTools((value) => !value);
  }
  const composer = useRef<HTMLTextAreaElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const theme = useTheme();
  const sidebar = useSidebar();
  const [overlay, setOverlay] = useState<Overlay>("none");
  // Null opens a phone on the section list; a wide screen shows General.
  const [settingsSection, setSettingsSection] =
    usePageState<SettingsSection | null>("alex.settings.tab", null);
  function connectProvider() {
    setSettingsSection("providers");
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
    const count = list.conversations.length;
    const index = list.conversations.findIndex((row) => row.id === active.id);
    // With no conversation selected, ↓ starts at the top and ↑ at the bottom.
    const next = index < 0 ? (delta > 0 ? 0 : count - 1) : index + delta;
    const row = list.conversations[(next + count) % count];
    if (row) ws.select(row.id);
  }
  // A conversation this page is still creating has no worker data to hold yet.
  const held =
    active.conversation && !active.starting
      ? active.conversation.id
      : undefined;
  const { panel } = usePanel();
  const draftProject =
    !active.id && !ws.project?.missing ? ws.project : undefined;
  const waiting = list.conversations.filter((row) => row.status === "waiting");
  const titles = useMemo(
    () => new Map(list.conversations.map((row) => [row.id, row.title])),
    [list.conversations],
  );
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
      model: choice.openModelPicker,
      showThinking: toggleThinking,
      tools: toggleTools,
      stop: () => {
        void active.stop();
      },
      settle: () => {
        active.settle();
      },
      tree: () => active.openTree(),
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
        worktreeBranch={(id) => ws.worktrees.of(id)?.branch}
        activeId={active.id}
        onSelect={ws.select}
        onNewChat={ws.newChat}
        searchRef={searchInput}
        onNavigate={closeSidebar}
        onOpen={open}
      />
      <SidebarInset className="h-dvh min-w-0 overflow-hidden">
        <ConversationFilesProvider
          folder={
            held
              ? { kind: "conversation", id: held }
              : draftProject
                ? { kind: "project", id: draftProject.id }
                : undefined
          }
          watching={Boolean(panel && isFilesView(panel))}
        >
          <ArtifactsProvider id={held}>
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
                  <Menu className="size-4.5" />
                </TooltipTrigger>
                <TooltipContent>
                  Toggle sidebar <ShortcutKbd id="sidebar" />
                </TooltipContent>
              </Tooltip>
              <ConversationHeader
                key={active.id ?? "new"}
                active={active}
                worktree={ws.activeWorktree}
                onManageWorktrees={() => {
                  setSettingsSection("worktrees");
                  open("settings");
                }}
              />
              {draftProject && <PanelButtons />}
            </header>
            {(ws.error || saveError) && (
              <p role="alert" className="px-3 py-2 text-sm text-destructive">
                {ws.error || saveError}
              </p>
            )}
            <HandsFreeProvider
              draftId={ws.worktree.nextId}
              unavailable={active.notFound || active.workerFailed}
              active={active}
              send={ws.send}
              disabledReason={ws.disabledReason}
            >
              <Switch>
                <Route path="/">
                  <NewConversationPage
                    ws={ws}
                    composerRef={composer}
                    picker={bind("project")}
                    onAddProject={() => open("folder")}
                    onConnect={connectProvider}
                  />
                </Route>
                <Route path="/c/:conversationId/*?">
                  <ConversationPage
                    showThinking={showThinking}
                    expandedTools={expandedTools}
                    ws={ws}
                    composerRef={composer}
                    onConnect={connectProvider}
                  />
                </Route>
                <Route>
                  <NotFound message="There's nothing at this address." />
                </Route>
              </Switch>
            </HandsFreeProvider>
          </ArtifactsProvider>
        </ConversationFilesProvider>
      </SidebarInset>
      <SettingsModal
        {...bind("settings")}
        section={settingsSection}
        setSection={setSettingsSection}
        projects={ws.projects}
        onAddProject={() => open("folder")}
        worktrees={ws.worktrees}
        titles={titles}
        onOpenConversation={(id) => {
          setOverlay("none");
          ws.select(id);
        }}
      />
      <FolderBrowser
        {...bind("folder")}
        selectProject={ws.setProject}
        addProject={ws.addProject}
      />
      <CommandPalette
        {...bind("palette")}
        projects={ws.projects.projects}
        hasConversation={Boolean(active.conversation)}
        onSelectConversation={ws.select}
        onSelectProject={ws.setProject}
      />
    </ShortcutsContext.Provider>
  );
}
