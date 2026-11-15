import { Folder, FolderGit2, Trash2 } from "lucide-react";
import { cn } from "cn";
import type { Project } from "@plugins/projects/contract";
import type { ProjectsData } from "@/features/projects/use-projects";
import { useSettingsNav } from "@/features/settings/navigation";
import {
  SettingsAddButton,
  SettingsGroup,
  SettingsRow,
  SettingsRowAction,
  timeAgo,
} from "@/components/settings-list";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

const key = (project: Project) => `project:${project.id}`;

export function ProjectSettings({
  projects,
  onAddProject,
}: {
  /** The layout's projects, so a removal shows at once here and in the sidebar. */
  projects: ProjectsData;
  onAddProject: () => void;
}) {
  const nav = useSettingsNav();
  const list = projects.projects.filter((p) => !nav.hidden(key(p)));
  const missing = list.filter((p) => p.missing);
  // Removing only forgets the row, so one tap does it; the toast can bring it back.
  function remove(gone: Project[]) {
    nav.defer(
      gone.length === 1
        ? `Removed ${gone[0]?.name}`
        : `Removed ${gone.length} projects`,
      gone.map(key),
      () => {
        for (const project of gone) projects.removeProject(project.id);
      },
    );
  }
  return (
    <>
      {projects.projectsError && (
        <div role="alert" className="flex flex-col items-start gap-2 px-1">
          <p className="text-sm text-destructive">{projects.projectsError}</p>
          <Button size="sm" variant="outline" onClick={projects.reloadProjects}>
            Try again
          </Button>
        </div>
      )}
      <SettingsGroup
        header="Projects"
        action={
          <SettingsAddButton label="Add project" onClick={onAddProject} />
        }
        footer="Folders Alex can work in. Removing one leaves its files on disk and its conversations in the sidebar."
      >
        {projects.projectsLoading && !projects.projectsError ? (
          <p
            role="status"
            className="flex items-center gap-2 px-4 py-3 text-sm text-muted-foreground"
          >
            <Spinner /> Loading projects…
          </p>
        ) : list.length ? (
          list.map((project) => {
            const Icon = project.kind === "git" ? FolderGit2 : Folder;
            return (
              <SettingsRow
                key={project.id}
                icon={
                  <Icon
                    aria-hidden="true"
                    className={cn(
                      "size-5",
                      project.missing && "text-destructive",
                    )}
                  />
                }
                label={
                  <span className="flex items-center gap-2">
                    <span className="truncate">{project.name}</span>
                    {project.missing && (
                      <span className="shrink-0 rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] font-medium text-destructive">
                        Folder not found
                      </span>
                    )}
                  </span>
                }
                detail={
                  <span title={project.path}>
                    {project.displayPath} ·{" "}
                    {project.kind === "git" ? "Git" : "Folder"} ·{" "}
                    {project.lastUsedAt
                      ? `used ${timeAgo(project.lastUsedAt)}`
                      : "not used yet"}
                  </span>
                }
                trailing={
                  <SettingsRowAction
                    label={`Remove ${project.name}`}
                    icon={<Trash2 />}
                    onClick={() => remove([project])}
                  />
                }
              />
            );
          })
        ) : (
          <p className="px-4 py-5 text-center text-sm text-muted-foreground">
            No projects yet. Add a folder to start conversations in it.
          </p>
        )}
      </SettingsGroup>
      {missing.length > 1 && (
        <SettingsGroup>
          <SettingsRow
            label={`Remove all missing (${missing.length})`}
            tone="destructive"
            onClick={() => remove(missing)}
          />
        </SettingsGroup>
      )}
    </>
  );
}
