import { useState } from "react";
import type { Project } from "../../../backend/plugins/projects/contract";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
} from "@/components/ui/popover";
import {
  Command,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandSeparator,
} from "@/components/ui/command";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { KeyHintFooter } from "@/features/shortcuts/shortcuts";

export function ProjectPicker({
  projects,
  current,
  onSelect,
  open,
  setOpen,
  onAdd,
  onRename,
  onRemove,
}: {
  projects: Project[];
  current: Project | undefined;
  onSelect: (id: string | null) => void;
  open: boolean;
  setOpen: (value: boolean) => void;
  onAdd: () => void;
  /** Shows the change at once; failures show where the projects are listed. */
  onRename: (id: string, name: string) => void;
  onRemove: (id: string) => void;
}) {
  const [editing, setEditing] = useState<Project>();
  const [name, setName] = useState("");
  const [confirming, setConfirming] = useState(false);
  function edit(project: Project | undefined) {
    setEditing(project);
    setName(project?.name ?? "");
    setConfirming(false);
  }
  function rename() {
    if (!editing || !name.trim()) return;
    onRename(editing.id, name.trim());
    edit(undefined);
  }
  function remove(project: Project) {
    onRemove(project.id);
    edit(undefined);
  }
  return (
    <Popover
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        edit(undefined);
      }}
    >
      <PopoverTrigger
        className="cursor-pointer underline decoration-border underline-offset-4"
        aria-label="Switch project"
      >
        {current?.name ?? "Choose a project"}
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="max-w-[calc(100vw-2rem)] p-0"
        initialFocus={true}
      >
        {editing ? (
          <form
            className="p-3"
            onSubmit={(event) => {
              event.preventDefault();
              rename();
            }}
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="project-name">Project name</FieldLabel>
                <Input
                  id="project-name"
                  value={name}
                  maxLength={200}
                  onChange={(event) => setName(event.target.value)}
                />
              </Field>
              <Field orientation="horizontal">
                <Button type="submit" size="sm" disabled={!name.trim()}>
                  Save
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => edit(undefined)}
                >
                  Cancel
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={confirming ? "destructive" : "ghost"}
                  className="ms-auto"
                  onClick={() =>
                    confirming ? remove(editing) : setConfirming(true)
                  }
                >
                  {confirming ? "Confirm remove" : "Remove"}
                </Button>
              </Field>
              <p className="text-sm text-muted-foreground">
                Removing only takes the project out of Alex. Files on disk stay
                as they are.
              </p>
            </FieldGroup>
          </form>
        ) : (
          <Command label="Search projects">
            <CommandInput
              className="text-base"
              placeholder="Search projects…"
              aria-label="Search projects"
            />
            <CommandList>
              <CommandEmpty className="text-base">
                No projects found.
              </CommandEmpty>
              <CommandGroup heading="Projects">
                {projects.map((project) => (
                  <CommandItem
                    className="text-base"
                    key={project.id}
                    value={`select ${project.name} ${project.path}`}
                    disabled={project.missing}
                    onSelect={() => {
                      onSelect(project.id);
                      setOpen(false);
                    }}
                  >
                    <span className="flex min-w-0 flex-col">
                      <span>
                        {project.name}
                        {project.missing && " · Folder not found"}
                      </span>
                      <span className="truncate text-sm text-muted-foreground">
                        {project.displayPath}
                      </span>
                    </span>
                  </CommandItem>
                ))}
                <CommandItem
                  className="text-base"
                  value="No project"
                  onSelect={() => {
                    onSelect(null);
                    setOpen(false);
                  }}
                >
                  No project
                </CommandItem>
              </CommandGroup>
              <CommandSeparator />
              <CommandGroup>
                <CommandItem
                  className="text-base"
                  onSelect={() => {
                    setOpen(false);
                    onAdd();
                  }}
                >
                  Add project…
                </CommandItem>
              </CommandGroup>
              {(current || projects.some((project) => project.missing)) && (
                <CommandGroup heading="Manage">
                  {current && (
                    <CommandItem
                      className="text-base"
                      value={`Rename or remove ${current.name}`}
                      onSelect={() => edit(current)}
                    >
                      Rename or remove {current.name}…
                    </CommandItem>
                  )}
                  {projects
                    .filter((project) => project.missing)
                    .map((project) => (
                      <CommandItem
                        className="text-base"
                        key={project.id}
                        value={`Remove ${project.name} ${project.id}`}
                        onSelect={() => remove(project)}
                      >
                        Remove {project.name} (folder not found)
                      </CommandItem>
                    ))}
                </CommandGroup>
              )}
            </CommandList>
          </Command>
        )}
        <KeyHintFooter />
      </PopoverContent>
    </Popover>
  );
}
