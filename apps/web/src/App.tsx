import { useEffect, useRef, useState } from "react";
import { Check, Menu, RotateCcw, Sparkles } from "lucide-react";
import { useWorkspace } from "@/features/workspace/use-workspace";
import { useTheme } from "@/features/workspace/use-theme";
import { cycle, models, thinkingLevels } from "@/features/workspace/data";
import {
  createShortcuts,
  ShortcutsContext,
  ShortcutKbd,
  useShortcutHandler,
} from "@/features/shortcuts/shortcuts";
import {
  SidebarProvider,
  SidebarInset,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  TooltipProvider,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Composer } from "@/components/composer";
import { ThreadView } from "@/components/thread-view";
import { WorkspaceSidebar } from "@/components/workspace-sidebar";
import { ProjectPicker } from "@/components/project-picker";
import { FolderBrowser } from "@/components/folder-browser";
import { CommandPalette } from "@/components/command-palette";
import { SettingsModal } from "@/components/settings-modal";

type Overlay = "none" | "project" | "folder" | "palette" | "settings";
export default function App() {
  return (
    <TooltipProvider>
      <SidebarProvider className="h-dvh min-h-0">
        <Workspace />
      </SidebarProvider>
    </TooltipProvider>
  );
}
function Workspace() {
  const ws = useWorkspace();
  const composer = useRef<HTMLTextAreaElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const theme = useTheme();
  const sidebar = useSidebar();
  const [overlay, setOverlay] = useState<Overlay>("none");
  const [install, setInstall] = useState<(() => void) | null>(null);
  useEffect(() => {
    function onInstall(event: Event) {
      if (!("prompt" in event) || typeof event.prompt !== "function") return;
      event.preventDefault();
      const prompt = event.prompt.bind(event);
      setInstall(() => () => {
        void prompt();
        setInstall(null);
      });
    }
    window.addEventListener("beforeinstallprompt", onInstall);
    return () => window.removeEventListener("beforeinstallprompt", onInstall);
  }, []);
  useEffect(() => {
    if (!sidebar.isMobile) sidebar.setOpenMobile(false);
  }, [sidebar.isMobile, sidebar.setOpenMobile]);
  function closeSidebar() {
    sidebar.setOpenMobile(false);
  }
  function open(next: Overlay) {
    closeSidebar();
    setOverlay(next);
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
      model: () => ws.setModel(cycle(models, ws.model)),
      thinking: () => ws.setThinking(cycle(thinkingLevels, ws.thinking)),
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
  const picker = (
    <ProjectPicker
      projects={ws.projects}
      current={ws.project}
      onSelect={ws.setProject}
      open={overlay === "project"}
      setOpen={(value) => setOverlay(value ? "project" : "none")}
      onAdd={() => open("folder")}
    />
  );
  const composerView = (
    <Composer key={ws.composerKey} ws={ws} inputRef={composer} />
  );
  return (
    <ShortcutsContext.Provider value={shortcuts}>
      <WorkspaceSidebar
        ws={ws}
        searchRef={searchInput}
        onNavigate={closeSidebar}
        onAdd={() => open("folder")}
        onSettings={() => open("settings")}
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
                      ? "Reopen thread"
                      : "Settle thread"}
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
        {ws.thread ? (
          <>
            <div className="min-h-0 flex-1">
              <ThreadView thread={ws.thread} projectPath={ws.project?.path} />
            </div>
            <div className="safe-bottom mx-auto flex w-full max-w-3xl shrink-0 flex-col gap-3 px-3 pt-3 md:px-8">
              {composerView}
            </div>
          </>
        ) : (
          <div className="safe-bottom flex min-h-0 flex-1 overflow-y-auto overscroll-contain px-3">
            <div className="mx-auto my-auto flex w-full max-w-2xl flex-col gap-6 py-8">
              <div className="flex flex-col items-center gap-3 text-center">
                <div className="grid size-11 place-items-center rounded-[13px] border bg-muted text-muted-foreground">
                  <Sparkles className="size-[21px]" />
                </div>
                <h1 className="text-2xl font-medium tracking-tight md:text-3xl">
                  {ws.project ? (
                    <>What should we build in {picker}?</>
                  ) : (
                    "What should we build?"
                  )}
                </h1>
                <div className="text-sm text-muted-foreground">
                  {ws.project ? (
                    <>
                      Or{" "}
                      <button
                        className="cursor-pointer underline underline-offset-4"
                        onClick={() => ws.setProject(null)}
                      >
                        start without a project
                      </button>
                    </>
                  ) : (
                    <>No project attached. {picker}</>
                  )}
                </div>
              </div>
              {composerView}
            </div>
          </div>
        )}
      </SidebarInset>
      <SettingsModal
        open={overlay === "settings"}
        setOpen={(value) => setOverlay(value ? "settings" : "none")}
      />
      <FolderBrowser
        data={ws.data}
        addProject={ws.addProject}
        open={overlay === "folder"}
        setOpen={(value) => setOverlay(value ? "folder" : "none")}
      />
      <CommandPalette
        threads={ws.threads}
        projects={ws.projects}
        hasThread={Boolean(ws.thread)}
        onSelectThread={ws.select}
        onSelectProject={ws.setProject}
        open={overlay === "palette"}
        setOpen={(value) => setOverlay(value ? "palette" : "none")}
        install={install}
      />
    </ShortcutsContext.Provider>
  );
}
