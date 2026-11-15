import { useState } from "react";
import { Folder, FolderGit2, FolderPlus } from "lucide-react";
import type { Project } from "@plugins/projects/contract";
import type { ProjectsData } from "@/features/projects/use-projects";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";

export function ProjectSettings({
  projects,
  onAddProject,
}: {
  /** The layout's projects, so a removal shows at once here and in the sidebar. */
  projects: ProjectsData;
  onAddProject: () => void;
}) {
  /** The projects waiting for confirmation: one, or every missing one. */
  const [removing, setRemoving] = useState<Project[]>();
  const list = projects.projects;
  const missing = list.filter((project) => project.missing);
  const [only] = removing ?? [];
  const single = removing?.length === 1 && only;
  return (
    <div className="mt-6 flex max-w-2xl flex-col gap-6">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={onAddProject}>
            <FolderPlus data-icon="inline-start" />
            Add project
          </Button>
          {missing.length > 0 && (
            <Button variant="ghost" onClick={() => setRemoving(missing)}>
              Remove all missing ({missing.length})
            </Button>
          )}
        </div>
        <p className="text-sm text-muted-foreground">
          Projects are the folders Alex can work in. Removing one only takes it
          out of Alex. Files on disk stay as they are.
        </p>
      </div>
      {projects.projectsError && (
        <p role="alert" className="text-sm text-destructive">
          {projects.projectsError}{" "}
          <Button size="sm" variant="ghost" onClick={projects.reloadProjects}>
            Try again
          </Button>
        </p>
      )}
      {projects.projectsLoading && !projects.projectsError && (
        <p role="status">
          <Spinner /> Loading projects…
        </p>
      )}
      {!projects.projectsLoading && !list.length && (
        <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          No projects yet. Add a folder to start conversations in it.
        </p>
      )}
      {!!list.length && (
        <ul className="flex flex-col gap-3">
          {list.map((project) => {
            const Icon = project.kind === "git" ? FolderGit2 : Folder;
            return (
              <li
                key={project.id}
                className="flex items-start gap-3 rounded-lg border p-4"
              >
                <Icon
                  aria-hidden="true"
                  className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="min-w-0 break-words text-sm font-medium">
                      {project.name}
                    </h3>
                    {project.missing && (
                      <Badge variant="destructive">Folder not found</Badge>
                    )}
                  </div>
                  <p
                    className="truncate text-xs text-muted-foreground"
                    title={project.path}
                  >
                    {project.displayPath}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {project.kind === "git" ? "Git repository" : "Folder"} ·{" "}
                    {project.lastUsedAt
                      ? `Last used ${new Date(project.lastUsedAt).toLocaleString()}`
                      : "Not used yet"}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  aria-label={`Remove ${project.name}`}
                  onClick={() => setRemoving([project])}
                >
                  Remove
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      <Dialog
        open={!!removing}
        onOpenChange={(open) => {
          if (!open) setRemoving(undefined);
        }}
      >
        <DialogContent>
          <DialogTitle>
            {single
              ? `Remove ${single.name}?`
              : `Remove ${removing?.length} missing projects?`}
          </DialogTitle>
          <DialogDescription>
            {single
              ? `Alex stops listing ${single.displayPath}. Files on disk stay as they are, and its conversations stay in the sidebar.`
              : "Their folders are already gone. Their conversations stay in the sidebar."}
          </DialogDescription>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="outline" onClick={() => setRemoving(undefined)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                for (const project of removing ?? [])
                  projects.removeProject(project.id);
                setRemoving(undefined);
              }}
            >
              {single ? "Remove project" : "Remove projects"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
