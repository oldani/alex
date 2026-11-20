import { useContext } from "react";
import type { ConversationSummary } from "@/features/conversations/use-conversation-list";
import type { Project } from "../../../backend/plugins/projects/contract";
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
  conversations,
  projects,
  hasConversation,
  onSelectConversation,
  onSelectProject,
  open,
  setOpen,
}: {
  conversations: ConversationSummary[];
  projects: Project[];
  hasConversation: boolean;
  onSelectConversation: (id: string) => void;
  onSelectProject: (id: string) => void;
  open: boolean;
  setOpen: (value: boolean) => void;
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
          className="text-base"
          aria-label="Search commands, conversations, and projects"
          placeholder="Search commands, conversations, projects…"
        />
        <CommandList>
          <CommandEmpty className="text-base">No matches found.</CommandEmpty>
          <CommandGroup heading="Actions">
            {shortcuts
              .filter((shortcut) => shortcut.palette)
              .map((shortcut) => (
                <CommandItem
                  className="text-base"
                  key={shortcut.id}
                  disabled={!shortcut.enabled}
                  value={`action ${shortcut.label}`}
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
          </CommandGroup>
          <CommandGroup heading="Conversations">
            {conversations.map((conversation) => (
              <CommandItem
                className="text-base"
                key={conversation.id}
                value={`conversation ${conversation.title}`}
                onSelect={() => {
                  onSelectConversation(conversation.id);
                  setOpen(false);
                }}
              >
                {conversation.title}
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading="Projects">
            {projects.map((project) => (
              <CommandItem
                className="text-base"
                key={project.id}
                value={`Switch to ${project.name}`}
                disabled={project.missing || hasConversation}
                onSelect={() => {
                  onSelectProject(project.id);
                  setOpen(false);
                }}
              >
                Switch to {project.name}
                {project.missing && " · Folder not found"}
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
        <KeyHintFooter />
      </Command>
    </CommandDialog>
  );
}
