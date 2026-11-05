import { useEffect, useState } from "react";
import { Check, Menu, RotateCcw, Sparkles } from "lucide-react";
import { toast, Toaster } from "sonner";
import { useWorkspace } from "@/features/workspace/use-workspace";
import { useTheme } from "@/features/workspace/use-theme";
import { models, thinkingLevels } from "@/features/workspace/data";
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
import { SettingsDialog } from "@/components/settings-dialog";

type Overlay = "none" | "project" | "folder" | "palette" | "settings";
export default function App() {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  return (
    <TooltipProvider>
      <SidebarProvider
        open={sidebarOpen}
        onOpenChange={setSidebarOpen}
        className="h-dvh min-h-0"
      >
        <Workspace
          toggleDesktopSidebar={() => setSidebarOpen((value) => !value)}
        />
      </SidebarProvider>
    </TooltipProvider>
  );
}
function Workspace({
  toggleDesktopSidebar,
}: {
  toggleDesktopSidebar: () => void;
}) {
  const ws = useWorkspace();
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
  function navigateThread(delta: number) {
    const index = ws.visible.findIndex((row) => row.id === ws.thread?.id);
    const row =
      ws.visible[(index + delta + ws.visible.length) % ws.visible.length];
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
      sidebar: () => {
        if (sidebar.isMobile) sidebar.setOpenMobile(!sidebar.openMobile);
        else toggleDesktopSidebar();
      },
      composer: () => ws.composer.current?.focus(),
      search: () => {
        if (sidebar.isMobile) sidebar.setOpenMobile(true);
        else if (!sidebar.open) toggleDesktopSidebar();
        // Wait for the Sheet to mount; its own initial focus then lands on search.
        requestAnimationFrame(() => ws.searchInput.current?.focus());
      },
      previous: () => navigateThread(-1),
      next: () => navigateThread(1),
      project: () => open("project"),
      model: () =>
        ws.setModel(
          models[(models.indexOf(ws.model) + 1) % models.length] ??
            "Sonnet 4.5",
        ),
      thinking: () =>
        ws.setThinking(
          thinkingLevels[
            (thinkingLevels.indexOf(ws.thinking) + 1) % thinkingLevels.length
          ] ?? "Medium",
        ),
      stop: ws.stop,
      settle: () => {
        void ws.settle();
      },
      add: () => open("folder"),
      settings: () => open("settings"),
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
  useShortcutHandler(shortcuts, overlay !== "none" || sidebar.openMobile);
  const picker = (
    <ProjectPicker
      ws={ws}
      open={overlay === "project"}
      setOpen={(value) => setOverlay(value ? "project" : "none")}
      onAdd={() => open("folder")}
    />
  );
  return (
    <ShortcutsContext.Provider value={shortcuts}>
      <WorkspaceSidebar
        ws={ws}
        onNavigate={closeSidebar}
        onClose={closeSidebar}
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
                  onClick={() => {
                    if (sidebar.isMobile)
                      sidebar.setOpenMobile(!sidebar.openMobile);
                    else toggleDesktopSidebar();
                  }}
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
                          void ws
                            .settle()
                            .catch((reason) => toast.error(String(reason)));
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
        {ws.thread ? (
          <>
            <div className="min-h-0 flex-1">
              <ThreadView ws={ws} />
            </div>
            <div className="safe-bottom mx-auto flex w-full max-w-3xl shrink-0 flex-col gap-3 px-3 pt-3 md:px-8">
              <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                {ws.project ? "Working in" : "No project ·"} {picker}{" "}
                {ws.project && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void ws.setProject(null)}
                  >
                    Work without a project
                  </Button>
                )}
              </div>
              <Composer ws={ws} />
            </div>
          </>
        ) : (
          <div className="safe-bottom flex min-h-0 flex-1 overflow-y-auto overscroll-contain px-3">
            <div className="mx-auto my-auto flex w-full max-w-2xl flex-col gap-6 py-8">
              <div className="flex flex-col items-center gap-3 text-center">
                <Sparkles className="size-8 text-muted-foreground" />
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
                        onClick={() => void ws.setProject(null)}
                      >
                        start without a project
                      </button>
                    </>
                  ) : (
                    <>No project attached. {picker}</>
                  )}
                </div>
              </div>
              <Composer ws={ws} />
              <div className="flex flex-wrap justify-center gap-2">
                {[
                  [
                    "Build a feature",
                    "Add keyboard navigation to the command menu.",
                  ],
                  [
                    "Find and fix a bug",
                    "Find potential bugs in the empty project state.",
                  ],
                  [
                    "Explore this project",
                    "Explain the architecture of this repository.",
                  ],
                ].map(([label, prompt]) => (
                  <Button
                    key={label}
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      ws.setDraft(prompt ?? "");
                      ws.composer.current?.focus();
                    }}
                  >
                    {label}
                  </Button>
                ))}
              </div>
              <Badge variant="outline" className="self-center">
                {ws.project
                  ? ws.project.name + " is ready"
                  : "Ready without a project"}
              </Badge>
            </div>
          </div>
        )}
      </SidebarInset>
      <FolderBrowser
        ws={ws}
        open={overlay === "folder"}
        setOpen={(value) => setOverlay(value ? "folder" : "none")}
      />
      <CommandPalette
        ws={ws}
        open={overlay === "palette"}
        setOpen={(value) => setOverlay(value ? "palette" : "none")}
        install={install}
      />
      <SettingsDialog
        open={overlay === "settings"}
        setOpen={(value) => setOverlay(value ? "settings" : "none")}
        dark={theme.dark}
        toggleTheme={theme.toggle}
      />
      <Toaster theme={theme.dark ? "dark" : "light"} />
    </ShortcutsContext.Provider>
  );
}
