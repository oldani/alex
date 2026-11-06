import { useContext } from "react";
import type { Project, Thread } from "@/features/workspace/data";
import {
  ShortcutsContext,
  ShortcutKbd,
  KeyHintFooter,
} from "@/features/shortcuts/shortcuts";
import {
  CommandDialog,
  Command,
  CommandInput,
  CommandList,
  CommandGroup,
  CommandItem,
  CommandEmpty,
  CommandShortcut,
} from "@/components/ui/command";

export function CommandPalette({
  threads,
  projects,
  hasThread,
  onSelectThread,
  onSelectProject,
  open,
  setOpen,
  install,
}: {
  threads: Thread[];
  projects: Project[];
  hasThread: boolean;
  onSelectThread: (id: string) => void;
  onSelectProject: (id: string) => void;
  open: boolean;
  setOpen: (value: boolean) => void;
  install: (() => void) | null;
}) {
  const shortcuts = useContext(ShortcutsContext);
  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title="Command palette"
      className="top-[15%] sm:max-w-xl"
    >
      <Command>
        <CommandInput
          aria-label="Search commands, threads, and projects"
          placeholder="Search commands, threads, projects…"
        />
        <CommandList>
          <CommandEmpty>No matches found.</CommandEmpty>
          <CommandGroup heading="Actions">
            {shortcuts
              .filter((shortcut) => shortcut.palette)
              .map((shortcut) => (
                <CommandItem
                  key={shortcut.id}
                  disabled={!shortcut.enabled}
                  value={"action " + shortcut.label}
                  onSelect={() => {
                    setOpen(false);
                    shortcut.action(0);
                  }}
                >
                  {shortcut.label}
                  <CommandShortcut>
                    <ShortcutKbd id={shortcut.id} />
                  </CommandShortcut>
                </CommandItem>
              ))}
            {install && (
              <CommandItem
                value="Install Alex"
                onSelect={() => {
                  setOpen(false);
                  install();
                }}
              >
                Install Alex
              </CommandItem>
            )}
          </CommandGroup>
          <CommandGroup heading="Threads">
            {threads.map((thread) => (
              <CommandItem
                key={thread.id}
                value={"thread " + thread.title}
                onSelect={() => {
                  onSelectThread(thread.id);
                  setOpen(false);
                }}
              >
                {thread.title}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading="Projects">
            {projects.map((project) => (
              <CommandItem
                key={project.id}
                value={"Switch to " + project.name}
                disabled={hasThread}
                onSelect={() => {
                  onSelectProject(project.id);
                  setOpen(false);
                }}
              >
                Switch to {project.name}
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
        <KeyHintFooter />
      </Command>
    </CommandDialog>
  );
}
