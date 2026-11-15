import { Folder, FolderGit2, Plus, Trash2 } from "lucide-react";
import type { ProjectsData } from "@/features/projects/use-projects";
import { SettingsSection } from "@/components/settings-section";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
} from "@/components/ui/item";
import { Spinner } from "@/components/ui/spinner";

export function ProjectSettings({
  projects,
  onAddProject,
}: {
  /** The layout's projects, so a removal shows at once here and in the sidebar. */
  projects: ProjectsData;
  onAddProject: () => void;
}) {
  const list = projects.projects;
  const missing = list.filter((project) => project.missing);
  return (
    <>
      {projects.projectsError && (
        <Alert variant="destructive">
          <AlertDescription className="flex flex-col items-start gap-3">
            {projects.projectsError}
            <Button variant="outline" onClick={projects.reloadProjects}>
              Try again
            </Button>
          </AlertDescription>
        </Alert>
      )}
      {projects.projectsLoading && !projects.projectsError ? (
        <p role="status" className="flex items-center gap-2 text-sm">
          <Spinner /> Loading projects…
        </p>
      ) : list.length ? (
        <SettingsSection
          title="Projects"
          action={
            <Button variant="ghost" size="sm" onClick={onAddProject}>
              <Plus data-icon="inline-start" />
              Add
            </Button>
          }
          description="Folders Alex can work in. Removing one leaves its files on disk and its conversations in the sidebar."
        >
          {list.map((project) => (
            <Item key={project.id} size="sm">
              <ItemMedia variant="icon">
                {project.kind === "git" ? <FolderGit2 /> : <Folder />}
              </ItemMedia>
              <ItemContent className="min-w-0">
                <ItemTitle>
                  {project.name}
                  {project.missing && (
                    <Badge variant="destructive">Folder not found</Badge>
                  )}
                </ItemTitle>
                <ItemDescription className="truncate" title={project.path}>
                  {project.displayPath} ·{" "}
                  {project.lastUsedAt
                    ? `Last used ${new Date(project.lastUsedAt).toLocaleString()}`
                    : "Not used yet"}
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Remove ${project.name}`}
                  onClick={() => projects.removeProject(project.id)}
                >
                  <Trash2 />
                </Button>
              </ItemActions>
            </Item>
          ))}
        </SettingsSection>
      ) : (
        <Empty className="border">
          <EmptyHeader>
            <EmptyTitle>No projects yet</EmptyTitle>
            <EmptyDescription>
              Add a folder to start conversations in it.
            </EmptyDescription>
          </EmptyHeader>
          <Button variant="outline" onClick={onAddProject}>
            <Plus data-icon="inline-start" />
            Add project
          </Button>
        </Empty>
      )}
      {missing.length > 1 && (
        <Button
          variant="destructive"
          className="self-start"
          onClick={() => {
            for (const project of missing) projects.removeProject(project.id);
          }}
        >
          Remove all missing ({missing.length})
        </Button>
      )}
    </>
  );
}
