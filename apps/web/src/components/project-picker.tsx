import type { Project } from "@/features/workspace/data";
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
import { KeyHintFooter } from "@/features/shortcuts/shortcuts";

export function ProjectPicker({
  projects,
  current,
  onSelect,
  open,
  setOpen,
  onAdd,
}: {
  projects: Project[];
  current: Project | undefined;
  onSelect: (id: string | null) => void;
  open: boolean;
  setOpen: (value: boolean) => void;
  onAdd: () => void;
}) {
  return (
    <Popover open={open} onOpenChange={setOpen}>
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
        <Command>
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
                  value={project.name}
                  onSelect={() => {
                    onSelect(project.id);
                    setOpen(false);
                  }}
                >
                  {project.name}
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
          </CommandList>
        </Command>
        <KeyHintFooter />
      </PopoverContent>
    </Popover>
  );
}
