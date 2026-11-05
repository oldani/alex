import type { Workspace } from "@/features/workspace/use-workspace";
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
import { toast } from "sonner";

export function ProjectPicker({
  ws,
  open,
  setOpen,
  onAdd,
}: {
  ws: Workspace;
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
        {ws.project?.name ?? "Choose a project"}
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
              {ws.projects.map((project) => (
                <CommandItem
                  key={project.id}
                  value={project.name}
                  onSelect={() => {
                    void ws
                      .setProject(project.id)
                      .catch((error) => toast.error(String(error)));
                    setOpen(false);
                  }}
                >
                  {project.name}
                </CommandItem>
              ))}
              <CommandItem
                value="No project"
                onSelect={() => {
                  void ws.setProject(null);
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
