import { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  FolderGit2,
  GitBranch,
  Plug,
  Settings2,
  Smartphone,
  X,
} from "lucide-react";
import { cn } from "cn";
import { useWatch } from "@earendil-works/chord/react";
import { Devices } from "@plugins/devices/contract";
import { useContract } from "@/lib/chord";
import type { ProjectsData } from "@/features/projects/use-projects";
import { useProviders } from "@/features/providers/use-providers";
import { clampThinking, findModel } from "@/features/providers/model-selection";
import {
  SettingsNavContext,
  type SettingsDetail,
  type SettingsNav,
  type SettingsSection,
} from "@/features/settings/navigation";
import { useIsMobile } from "@/hooks/use-mobile";
import { GeneralSettings } from "@/components/general-settings";
import { ProviderPage, ProviderSettings } from "@/components/provider-settings";
import { ProviderSignIn } from "@/components/provider-sign-in";
import { ProjectSettings } from "@/components/project-settings";
import { WorktreeSettings } from "@/components/worktree-settings";
import type { WorktreesData } from "@/features/worktrees/use-worktrees";
import {
  AddDevicePage,
  DevicePage,
  DevicesSettings,
} from "@/components/devices-settings";
import { SettingsGroup } from "@/components/settings-section";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
} from "@/components/ui/sidebar";

const sections = [
  { id: "general", label: "General", Icon: Settings2 },
  { id: "providers", label: "Providers", Icon: Plug },
  { id: "projects", label: "Projects", Icon: FolderGit2 },
  { id: "worktrees", label: "Worktrees", Icon: GitBranch },
  { id: "devices", label: "Devices", Icon: Smartphone },
] as const;
const labelOf = (id: SettingsSection) =>
  sections.find((s) => s.id === id)?.label ?? "";

type Props = {
  open: boolean;
  setOpen: (value: boolean) => void;
  /** The open section; `null` shows a phone the section list. */
  section: SettingsSection | null;
  setSection: (value: SettingsSection | null) => void;
  projects: ProjectsData;
  onAddProject: () => void;
  worktrees: WorktreesData;
  /** Titles of the conversations the page has listed, by ID. */
  titles: ReadonlyMap<string, string>;
  onOpenConversation: (id: string) => void;
};

/**
 * Settings: a sidebar beside the open section on wide screens, and on a phone the section list,
 * then pages that slide in. Escape and the back button go back one page.
 */
export function SettingsModal({ open, setOpen, ...props }: Props) {
  // Set by the open body, so Escape goes back a page before it closes settings.
  const back = useRef<() => boolean>(() => false);
  return (
    <Dialog
      open={open}
      onOpenChange={(next, details) => {
        if (!next && details.reason === "escape-key" && back.current()) {
          details.cancel();
          return;
        }
        setOpen(next);
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="flex gap-0 overflow-hidden bg-muted p-0 dark:bg-background max-md:inset-0 max-md:h-dvh max-md:max-w-none max-md:translate-0 max-md:rounded-none sm:max-w-none md:h-[min(640px,calc(100dvh-4rem))] md:max-w-[min(880px,calc(100vw-4rem))]"
      >
        <DialogTitle className="sr-only">Settings</DialogTitle>
        <SettingsBody {...props} back={back} />
      </DialogContent>
    </Dialog>
  );
}

function SettingsBody({
  section,
  setSection,
  projects,
  onAddProject,
  worktrees,
  titles,
  onOpenConversation,
  back,
}: Omit<Props, "open" | "setOpen"> & {
  back: React.RefObject<() => boolean>;
}) {
  const isMobile = useIsMobile();
  // Pages opened from the section, newest last. Closing settings drops them.
  const [details, setDetails] = useState<
    { detail: SettingsDetail; title: string }[]
  >([]);
  const [direction, setDirection] = useState<"forward" | "back">("forward");
  const shown = section ?? (isMobile ? null : "general");
  const missing = projects.projects.filter((p) => p.missing).length;

  function goBack() {
    if (details.length) setDetails((d) => d.slice(0, -1));
    else if (isMobile && section) setSection(null);
    else return false;
    setDirection("back");
    return true;
  }
  useEffect(() => {
    back.current = goBack;
  });
  function openSection(id: SettingsSection) {
    setDirection("forward");
    setDetails([]);
    setSection(id);
  }
  const nav: SettingsNav = {
    open(detail, title) {
      setDirection("forward");
      setDetails((d) => [...d, { detail, title }]);
    },
    back: goBack,
    replace(detail) {
      setDetails((d) =>
        d.map((e, i) => (i === d.length - 1 ? { ...e, detail } : e)),
      );
    },
  };

  const top = details.at(-1);
  const title = top?.title ?? (shown ? labelOf(shown) : "Settings");
  const backLabel =
    details.length > 1
      ? details.at(-2)?.title
      : details.length === 1 && shown
        ? labelOf(shown)
        : isMobile && shown
          ? "Settings"
          : undefined;

  return (
    <SettingsNavContext value={nav}>
      <SidebarProvider className="min-h-0">
        <Sidebar collapsible="none" className="hidden w-56 border-r md:flex">
          <SidebarContent>
            <SidebarGroup className="gap-1 p-3">
              <p className="px-2.5 pt-3 pb-2 text-lg font-semibold">Settings</p>
              <SidebarGroupContent>
                <SidebarMenu>
                  {sections.map(({ id, label, Icon }) => (
                    <SidebarMenuItem key={id}>
                      <SidebarMenuButton
                        isActive={id === shown}
                        onClick={() => openSection(id)}
                        className="h-9 rounded-lg text-base text-muted-foreground data-active:bg-background data-active:text-foreground data-active:shadow-xs data-active:ring-1 data-active:ring-border/70 data-active:[&>svg]:text-primary dark:data-active:bg-accent dark:data-active:ring-0 dark:data-active:[&>svg]:text-chart-2"
                      >
                        <Icon className="size-4.5" />
                        <span>{label}</span>
                      </SidebarMenuButton>
                      {id === "projects" && missing > 0 && (
                        <SidebarMenuBadge>
                          <span
                            role="img"
                            aria-label="A project folder is missing"
                            className="size-1.5 rounded-full bg-destructive"
                          />
                        </SidebarMenuBadge>
                      )}
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
        </Sidebar>
        <main className="flex min-w-0 flex-1 flex-col">
          <header className="safe-top shrink-0">
            <div className="relative flex h-12 items-center px-2">
              {backLabel && (
                <Button
                  variant="ghost"
                  onClick={goBack}
                  className="max-w-[40%] min-w-0 gap-0.5 px-1 text-base font-normal text-primary hover:text-primary dark:text-chart-2"
                >
                  <ChevronLeft className="size-4.5" data-icon="inline-start" />
                  <span className="truncate">{backLabel}</span>
                </Button>
              )}
              {shown && (
                <h2 className="pointer-events-none absolute inset-x-0 mx-auto w-fit max-w-[45%] truncate text-center text-base font-semibold">
                  {title}
                </h2>
              )}
              <DialogClose
                render={
                  <Button
                    variant="ghost"
                    size="icon-lg"
                    className="ml-auto rounded-full"
                    aria-label="Close settings"
                  />
                }
              >
                <X className="size-4.5" />
              </DialogClose>
            </div>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div
              key={`${shown}/${details.length}/${top?.title ?? ""}`}
              className={cn(
                "safe-bottom flex flex-col gap-5 px-4 pt-1 pb-8 duration-200 ease-out animate-in fade-in-0 md:px-5 md:pb-6",
                direction === "forward"
                  ? "slide-in-from-right-4"
                  : "slide-in-from-left-4",
              )}
            >
              {top ? (
                <Detail detail={top.detail} />
              ) : shown === "general" ? (
                <GeneralSettings />
              ) : shown === "providers" ? (
                <ProviderSettings />
              ) : shown === "projects" ? (
                <ProjectSettings
                  projects={projects}
                  onAddProject={onAddProject}
                />
              ) : shown === "worktrees" ? (
                <WorktreeSettings
                  worktrees={worktrees}
                  projects={projects}
                  titles={titles}
                  onOpenConversation={onOpenConversation}
                />
              ) : shown === "devices" ? (
                <DevicesSettings />
              ) : (
                <>
                  <h2 className="-mb-1 px-1 text-3xl font-bold tracking-tight">
                    Settings
                  </h2>
                  <SectionList
                    projects={projects}
                    worktrees={worktrees}
                    onOpen={openSection}
                  />
                </>
              )}
            </div>
          </div>
        </main>
      </SidebarProvider>
    </SettingsNavContext>
  );
}

/** A phone's first page: every section with a one-line summary of what's in it. */
function SectionList({
  projects,
  worktrees,
  onOpen,
}: {
  projects: ProjectsData;
  worktrees: WorktreesData;
  onOpen: (id: SettingsSection) => void;
}) {
  const { settings, models, providers } = useProviders();
  const devices = useWatch(useContract(Devices, {}).ref?.devices);
  const model = findModel(models, settings?.defaultModel);
  const level =
    model &&
    clampThinking(model.thinkingLevels, settings?.defaultThinking ?? "medium");
  const connected = providers?.filter((p) => p.stored).length;
  const count = projects.projects.length;
  const missing = projects.projects.filter((p) => p.missing).length;
  const ready = worktrees.worktrees.filter((w) => w.state === "ready").length;
  const summary: Record<SettingsSection, string | undefined> = {
    general:
      settings &&
      (model
        ? `${model.name}${level && level !== "off" ? ` · ${level[0]?.toUpperCase()}${level.slice(1)}` : ""}`
        : "Choose a model for each conversation"),
    providers:
      connected === undefined
        ? undefined
        : connected
          ? `${connected} connected`
          : "None connected",
    projects: projects.projectsLoading
      ? undefined
      : `${count} ${count === 1 ? "project" : "projects"}${missing ? ` · ${missing} missing` : ""}`,
    worktrees: worktrees.loading
      ? undefined
      : `${ready} ${ready === 1 ? "worktree" : "worktrees"}`,
    devices: devices && `${devices.length} signed in`,
  };
  return (
    <SettingsGroup>
      {sections.map(({ id, label, Icon }) => (
        <Item
          key={id}
          render={
            // oxlint-disable-next-line jsx-a11y/control-has-associated-label -- Base UI renders this Item's visible title inside the button.
            <button type="button" onClick={() => onOpen(id)} />
          }
        >
          <ItemMedia
            variant="icon"
            className="size-8 rounded-lg bg-muted text-foreground"
          >
            <Icon className="size-4.5" />
          </ItemMedia>
          <ItemContent className="min-w-0">
            <ItemTitle className="text-base">{label}</ItemTitle>
            {summary[id] && <ItemDescription>{summary[id]}</ItemDescription>}
          </ItemContent>
          <ItemActions>
            <ChevronRight
              aria-hidden="true"
              className="size-4.5 text-muted-foreground/60"
            />
          </ItemActions>
        </Item>
      ))}
    </SettingsGroup>
  );
}

function Detail({ detail }: { detail: SettingsDetail }) {
  switch (detail.kind) {
    case "provider":
      return <ProviderPage id={detail.id} />;
    case "sign-in":
      return (
        <ProviderSignIn providerId={detail.provider} loginId={detail.loginId} />
      );
    case "device":
      return <DevicePage id={detail.id} />;
    case "add-device":
      return <AddDevicePage />;
  }
}
