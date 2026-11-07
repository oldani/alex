import { useEffect, useRef, useState } from "react";
import { Check, Menu, RotateCcw } from "lucide-react";
import { Route, Switch } from "wouter";
import { useWorkspace } from "@/features/workspace/use-workspace";
import { useTheme } from "@/features/workspace/use-theme";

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
import { Badge } from "@/components/ui/badge";
import { WorkspaceSidebar } from "@/components/workspace-sidebar";
import { FolderBrowser } from "@/components/folder-browser";
import { CommandPalette } from "@/components/command-palette";
import { SettingsModal } from "@/components/settings-modal";
import { NewThreadPage } from "@/pages/new-thread-page";
import { ThreadPage } from "@/pages/thread-page";
import { NotFound } from "@/pages/not-found";
import type { Overlay, OverlayBinding } from "@/lib/overlay";

/**
 * The persistent frame around every page: sidebar, header and routes.
 * Also owns what pages can't: the overlays (one open at a time, opened
 * from several places) and the global keyboard shortcuts.
 */
export function Layout() {
  const ws = useWorkspace();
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
  function navigateThread(delta: 1 | -1) {
    const count = ws.visible.length;
    const index = ws.visible.findIndex((row) => row.id === ws.thread?.id);
    // With no thread selected, ↓ starts at the top and ↑ at the bottom.
    const next = index < 0 ? (delta > 0 ? 0 : count - 1) : index + delta;
    const row = ws.visible[(next + count) % count];
    if (row) ws.select(row.id);
  }
  const waiting = ws.visible.filter((row) => row.status === "waiting");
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
      previous: () => navigateThread(-1),
      next: () => navigateThread(1),
      project: () => {
        if (!ws.thread) open("project");
      },
      model: ws.cycleModel,
      thinking: ws.cycleThinking,
      stop: ws.stop,
      settle: () => {
        void ws.settle();
      },
      add: () => open("folder"),
      theme: theme.toggle,
      waiting: (index) => {
        const thread = waiting[index];
        if (thread) ws.select(thread.id);
      },
    },
    {
      running: ws.running,
      hasThread: Boolean(ws.thread),
      waitingCount: waiting.length,
    },
  );
  useShortcutHandler(shortcuts);
  return (
    <ShortcutsContext.Provider value={shortcuts}>
      <WorkspaceSidebar
        ws={ws}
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
          <div className="flex min-w-0 items-center gap-2">
            {ws.thread && (
              <>
                <Badge variant="secondary">{ws.thread.status}</Badge>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={ws.running}
                        onClick={() => {
                          void ws.settle();
                        }}
                      />
                    }
                  >
                    {ws.thread.status === "settled" ? (
                      <RotateCcw data-icon="inline-start" />
                    ) : (
                      <Check data-icon="inline-start" />
                    )}
                    {ws.thread.status === "settled"
                      ? "Reopen conversation"
                      : "Settle conversation"}
                  </TooltipTrigger>
                  <TooltipContent>
                    <ShortcutKbd id="settle" />
                  </TooltipContent>
                </Tooltip>
              </>
            )}
          </div>
        </header>
        {ws.error && (
          <p role="alert" className="px-3 py-2 text-sm text-destructive">
            {ws.error}
          </p>
        )}
        <Switch>
          <Route path="/">
            <NewThreadPage
              ws={ws}
              composerRef={composer}
              picker={bind("project")}
              onAddProject={() => open("folder")}
              onConnect={connectProvider}
            />
          </Route>
          <Route path="/t/:threadId">
            <ThreadPage
              ws={ws}
              composerRef={composer}
              onConnect={connectProvider}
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
        threads={ws.threads}
        projects={ws.projects}
        hasThread={Boolean(ws.thread)}
        onSelectThread={ws.select}
        onSelectProject={ws.setProject}
      />
    </ShortcutsContext.Provider>
  );
}
