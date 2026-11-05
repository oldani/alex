import { useContext } from "react";
import type { Workspace } from "@/features/workspace/use-workspace";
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
  ws,
  open,
  setOpen,
  install,
}: {
  ws: Workspace;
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
            {shortcuts.map((shortcut) => (
              <CommandItem
                key={shortcut.id}
                disabled={!shortcut.enabled()}
                value={"action " + shortcut.label}
                onSelect={() => {
                  setOpen(false);
                  shortcut.action();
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
            {ws.threads.map((thread) => (
              <CommandItem
                key={thread.id}
                value={"thread " + thread.title}
                onSelect={() => {
                  ws.select(thread.id);
                  setOpen(false);
                }}
              >
                {thread.title}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading="Projects">
            {ws.projects.map((project) => (
              <CommandItem
                key={project.id}
                value={"Switch to " + project.name}
                disabled={Boolean(ws.thread)}
                onSelect={() => {
                  void ws.setProject(project.id);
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
