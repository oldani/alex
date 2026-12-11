import { Trash2 } from "@lucide/solid";
import type { Project, ProjectId } from "@alex/app/v1";
import {
  action,
  createOptimisticStore,
  createSignal,
  For,
  Show,
  useContext,
} from "solid-js";
import { Button } from "@/components/ui/button";
import { IconButton } from "@/components/ui/icon-button";
import { Input } from "@/components/ui/input";
import { errorText } from "@/lib/errors";
import { AppStateContext } from "@/state/app-state";
import { ErrorLine, SettingGroup } from "./row";

export function ProjectsSettings() {
  const state = useContext(AppStateContext);
  const { data } = state;
  const [error, setError] = createSignal("");
  const [projects, setProjects] = createOptimisticStore<Project[]>(
    () => [...(data.projects.projects() ?? [])],
    [],
  );
  const rename = action(function* (id: ProjectId, name: string) {
    setError("");
    setProjects((list) => {
      const project = list.find((p) => p.id === id);
      if (project) project.name = name;
    });
    try {
      yield data.projects.rename(id, name);
    } catch (failure) {
      setError(errorText(failure));
    }
  });
  const remove = action(function* (id: ProjectId) {
    setError("");
    setProjects((list) => list.filter((p) => p.id !== id));
    try {
      yield data.projects.remove(id);
    } catch (failure) {
      setError(errorText(failure));
    }
  });
  return (
    <SettingGroup description="Folders Alex can work in. Removing one leaves its files on disk and its conversations in the sidebar.">
      <ErrorLine>{error()}</ErrorLine>
      <ul class="flex flex-col">
        <For each={projects} keyed={(project) => project.id}>
          {(project) => (
            <li class="flex items-center gap-3 border-t border-border px-4 py-2.5 first:border-t-0">
              <div class="flex min-w-0 flex-1 flex-col gap-1">
                <ProjectName
                  name={project().name}
                  onRename={(name) => rename(project().id, name)}
                />
                <span class="truncate px-2.5 font-mono text-xs text-subtle-foreground">
                  {project().missing
                    ? "Folder not found"
                    : project().displayPath}
                </span>
              </div>
              <IconButton
                label={`Remove ${project().name}`}
                size="sm"
                onClick={() => remove(project().id)}
              >
                <Trash2 />
              </IconButton>
            </li>
          )}
        </For>
      </ul>
      <div class="px-4 pt-2 pb-3">
        <Button size="sm" onClick={() => state.dialogs.openAddProject()}>
          Add project
        </Button>
      </div>
    </SettingGroup>
  );
}

function ProjectName(props: {
  name: string;
  onRename: (name: string) => void;
}) {
  const [draft, setDraft] = createSignal<string>();
  const commit = () => {
    const value = draft()?.trim();
    setDraft(undefined);
    if (value && value !== props.name) props.onRename(value);
  };
  return (
    <Show when={props.name} keyed>
      {(name) => (
        <Input
          aria-label={`Name of ${name}`}
          value={draft() ?? name}
          onValueChange={(value) => setDraft(value)}
          onBlur={() => commit()}
          onKeyDown={(event: KeyboardEvent) => {
            if (event.key === "Enter") {
              event.preventDefault();
              commit();
            } else if (event.key === "Escape" && draft() !== undefined) {
              event.preventDefault();
              event.stopPropagation();
              setDraft(undefined);
            }
          }}
          class="h-7 border-transparent bg-transparent text-sm hover:border-input"
        />
      )}
    </Show>
  );
}
