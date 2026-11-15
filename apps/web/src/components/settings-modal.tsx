import { GeneralSettings } from "@/components/general-settings";
import { ProviderSettings } from "@/components/provider-settings";
import { ProjectSettings } from "@/components/project-settings";
import { DevicesSettings } from "@/components/devices-settings";
import { Smartphone, Plug, Settings, FolderGit2 } from "lucide-react";
import type { ProjectsData } from "@/features/projects/use-projects";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

const sections = [
  { id: "general", label: "General", Icon: Settings },
  { id: "providers", label: "Providers", Icon: Plug },
  { id: "projects", label: "Projects", Icon: FolderGit2 },
  { id: "devices", label: "Devices", Icon: Smartphone },
] as const;
export type SettingsSection = (typeof sections)[number]["id"];

export function SettingsModal({
  open,
  setOpen,
  section,
  setSection,
  projects,
  onAddProject,
}: {
  open: boolean;
  setOpen: (value: boolean) => void;
  section: SettingsSection;
  setSection: (value: SettingsSection) => void;
  projects: ProjectsData;
  onAddProject: () => void;
}) {
  // Page state from before a section existed falls back to General.
  const current = sections.find((item) => item.id === section) ?? sections[0];
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="flex flex-col sm:flex-row h-[calc(100dvh-2rem)] max-w-[calc(100%-2rem)] gap-0 overflow-hidden p-0 sm:max-w-[calc(100%-4rem)] sm:h-[calc(100dvh-4rem)]">
        <aside className="flex shrink-0 flex-col gap-4 border-b bg-sidebar p-3 sm:w-56 sm:border-b-0 sm:border-r sm:p-4">
          <DialogTitle>Settings</DialogTitle>
          <nav
            aria-label="Settings"
            className="flex gap-1 overflow-x-auto sm:flex-col sm:overflow-visible"
          >
            {sections.map(({ id, label, Icon }) => (
              <Button
                key={id}
                variant={current.id === id ? "secondary" : "ghost"}
                className="flex-1 justify-center sm:justify-start sm:w-full sm:flex-none"
                aria-current={current.id === id ? "page" : undefined}
                onClick={() => setSection(id)}
              >
                <Icon data-icon="inline-start" className="hidden sm:block" />
                {label}
              </Button>
            ))}
          </nav>
        </aside>
        <section
          aria-labelledby="settings-section-title"
          className="min-w-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6"
        >
          <h2 id="settings-section-title" className="pr-8 text-sm font-medium">
            {current.label}
          </h2>
          {current.id === "providers" ? (
            <ProviderSettings />
          ) : current.id === "projects" ? (
            <ProjectSettings projects={projects} onAddProject={onAddProject} />
          ) : current.id === "devices" ? (
            <DevicesSettings />
          ) : (
            <GeneralSettings />
          )}
        </section>
      </DialogContent>
    </Dialog>
  );
}
