import { useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  FolderGit2,
  Plug,
  Settings2,
  Smartphone,
  X,
} from "lucide-react";
import { cn } from "cn";
import type { ProjectsData } from "@/features/projects/use-projects";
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
import {
  AddDevicePage,
  DevicePage,
  DevicesSettings,
} from "@/components/devices-settings";
import { SettingsSection as Section } from "@/components/settings-section";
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
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
} from "@/components/ui/sidebar";

const sections = [
  { id: "general", label: "General", Icon: Settings2 },
  { id: "providers", label: "Providers", Icon: Plug },
  { id: "projects", label: "Projects", Icon: FolderGit2 },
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
        className="flex gap-0 overflow-hidden p-0 max-md:inset-0 max-md:h-dvh max-md:max-w-none max-md:translate-0 max-md:rounded-none sm:max-w-none md:h-[min(640px,calc(100dvh-4rem))] md:max-w-[min(880px,calc(100vw-4rem))]"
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
            <SidebarGroup>
              <p className="px-2 pt-3 pb-2 text-base font-semibold">Settings</p>
              <SidebarGroupContent>
                <SidebarMenu>
                  {sections.map(({ id, label, Icon }) => (
                    <SidebarMenuItem key={id}>
                      <SidebarMenuButton
                        isActive={id === shown}
                        onClick={() => openSection(id)}
                      >
                        <Icon />
                        <span>{label}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>
        </Sidebar>
        <main className="flex min-w-0 flex-1 flex-col">
          <header className="safe-top shrink-0">
            <div className="flex h-14 items-center gap-2 px-2">
              {backLabel && (
                <Button variant="ghost" onClick={goBack} className="min-w-0">
                  <ChevronLeft data-icon="inline-start" />
                  <span className="truncate">{backLabel}</span>
                </Button>
              )}
              <DialogClose
                render={
                  <Button
                    variant="ghost"
                    size="icon"
                    className="ml-auto"
                    aria-label="Close settings"
                  />
                }
              >
                <X />
              </DialogClose>
            </div>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <div
              key={`${shown}/${details.length}/${top?.title ?? ""}`}
              className={cn(
                "safe-bottom flex flex-col gap-6 px-4 pt-2 pb-6 duration-200 ease-out animate-in fade-in-0 md:px-6",
                direction === "forward"
                  ? "slide-in-from-right-4"
                  : "slide-in-from-left-4",
              )}
            >
              <h2 className="text-xl font-semibold">{title}</h2>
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
              ) : shown === "devices" ? (
                <DevicesSettings />
              ) : (
                <Section>
                  {sections.map(({ id, label, Icon }) => (
                    <Item
                      key={id}
                      size="sm"
                      className="rounded-none text-left hover:bg-muted"
                      render={
                        <button type="button" onClick={() => openSection(id)} />
                      }
                    >
                      <ItemMedia variant="icon">
                        <Icon />
                      </ItemMedia>
                      <ItemContent>
                        <ItemTitle>{label}</ItemTitle>
                      </ItemContent>
                      <ItemActions>
                        <ChevronRight
                          aria-hidden="true"
                          className="text-muted-foreground"
                        />
                      </ItemActions>
                    </Item>
                  ))}
                </Section>
              )}
            </div>
          </div>
        </main>
      </SidebarProvider>
    </SettingsNavContext>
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
