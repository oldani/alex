import { Folder, FolderGit2, Trash2 } from "lucide-react";
import { cn } from "cn";
import type { ProjectsData } from "@/features/projects/use-projects";
import {
  AddButton,
  itemButton,
  SettingsGroup,
  timeAgo,
} from "@/components/settings-section";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
      <SettingsGroup
        title="Projects"
        action={<AddButton label="Add project" onClick={onAddProject} />}
        description="Folders Alex can work in. Removing one leaves its files on disk and its conversations in the sidebar."
      >
        {projects.projectsLoading && !projects.projectsError ? (
          <Item>
            <ItemDescription className="flex items-center gap-2">
              <Spinner /> Loading projects…
            </ItemDescription>
          </Item>
        ) : list.length ? (
          list.map((project) => (
            <Item key={project.id}>
              <ItemMedia
                className={cn(
                  "text-muted-foreground",
                  project.missing && "text-destructive",
                )}
              >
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
                    ? `used ${timeAgo(project.lastUsedAt)}`
                    : "not used yet"}
                </ItemDescription>
              </ItemContent>
              <ItemActions>
                <Button
                  variant="ghost"
                  size="icon-lg"
                  aria-label={`Remove ${project.name}`}
                  className="-mr-2 rounded-full text-muted-foreground hover:text-destructive"
                  onClick={() => projects.removeProject(project.id)}
                >
                  <Trash2 />
                </Button>
              </ItemActions>
            </Item>
          ))
        ) : (
          <Item className="justify-center py-5!">
            <ItemDescription className="text-center text-sm!">
              No projects yet. Add a folder to start conversations in it.
            </ItemDescription>
          </Item>
        )}
      </SettingsGroup>
      {missing.length > 1 && (
        <SettingsGroup>
          <Item
            className={itemButton}
            render={
              <button
                type="button"
                onClick={() => {
                  for (const project of missing)
                    projects.removeProject(project.id);
                }}
              />
            }
          >
            <ItemContent>
              <ItemTitle className="text-destructive">
                Remove all missing ({missing.length})
              </ItemTitle>
            </ItemContent>
          </Item>
        </SettingsGroup>
      )}
    </>
  );
}
