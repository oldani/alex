import { useState } from "react";
import type { Project } from "@alex/protocol";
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
import { errorMessage } from "@/lib/api";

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
  onRename: (id: string, name: string) => Promise<unknown>;
  onRemove: (id: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState<Project>();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  async function rename() {
    if (!editing || pending || !name.trim()) return;
    setPending(true);
    setError("");
    try {
      await onRename(editing.id, name.trim());
      setEditing(undefined);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setPending(false);
    }
  }
  async function remove(project: Project) {
    if (pending) return;
    setPending(true);
    setError("");
    try {
      await onRemove(project.id);
    } catch (reason) {
      setError(errorMessage(reason));
    } finally {
      setPending(false);
    }
  }
  return (
    <Popover
      open={open}
      onOpenChange={(value) => {
        setOpen(value);
        setEditing(undefined);
        setError("");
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
              void rename();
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
                <Button
                  type="submit"
                  size="sm"
                  disabled={pending || !name.trim()}
                >
                  Save
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setEditing(undefined)}
                >
                  Cancel
                </Button>
              </Field>
            </FieldGroup>
          </form>
        ) : (
          <Command label="Search projects">
            <CommandInput
              placeholder="Search projects…"
              aria-label="Search projects"
            />
            <CommandList>
              <CommandEmpty>No projects found.</CommandEmpty>
              <CommandGroup heading="Projects">
                {projects.map((project) => (
                  <CommandItem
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
                      <span className="truncate text-xs text-muted-foreground">
                        {project.displayPath}
                      </span>
                    </span>
                  </CommandItem>
                ))}
                <CommandItem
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
                  onSelect={() => {
                    setOpen(false);
                    onAdd();
                  }}
                >
                  Add project…
                </CommandItem>
              </CommandGroup>
              {projects.length > 0 && (
                <CommandGroup heading="Manage projects">
                  {projects.map((project) => (
                    <CommandItem
                      key={project.id}
                      value={`Rename ${project.name}`}
                      onSelect={() => {
                        setEditing(project);
                        setName(project.name);
                        setError("");
                      }}
                    >
                      Rename {project.name}…
                    </CommandItem>
                  ))}
                  {projects.map((project) => (
                    <CommandItem
                      key={project.id}
                      value={`Remove ${project.name}`}
                      disabled={pending}
                      onSelect={() => void remove(project)}
                    >
                      Remove {project.name}
                    </CommandItem>
                  ))}
                </CommandGroup>
              )}
            </CommandList>
          </Command>
        )}
        {error && (
          <p role="alert" className="px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}
        <KeyHintFooter />
      </PopoverContent>
    </Popover>
  );
}
