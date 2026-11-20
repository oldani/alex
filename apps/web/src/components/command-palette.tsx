import { useContext, useEffect, useState } from "react";
import { defaultFilter } from "cmdk";
import { useSearch } from "@/features/search/use-search";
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

const conversationPrefix = "catalog-conversation:";
const filter: typeof defaultFilter = (value, query, keywords) =>
  value.startsWith(conversationPrefix)
    ? 1
    : defaultFilter(value, query, keywords);

export function CommandPalette({
  projects,
  hasConversation,
  onSelectConversation,
  onSelectProject,
  open,
  setOpen,
}: {
  projects: Project[];
  hasConversation: boolean;
  onSelectConversation: (id: string) => void;
  onSelectProject: (id: string) => void;
  open: boolean;
  setOpen: (value: boolean) => void;
}) {
  const shortcuts = useContext(ShortcutsContext);
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (!open) setQuery("");
  }, [open]);
  const search = useSearch(query, [], { mode: "conversations", enabled: open });
  const conversations = search.results?.conversations ?? [];
  return (
    <CommandDialog
      open={open}
      onOpenChange={setOpen}
      title="Command palette"
      className="top-[15%] sm:max-w-xl"
    >
      <Command filter={filter}>
        <CommandInput
          value={query}
          onValueChange={setQuery}
          maxLength={500}
          className="text-base"
          aria-label="Search commands, conversations, and projects"
          placeholder="Search commands, conversations, projects…"
        />
        <CommandList>
          {search.loading ? (
            <p
              role="status"
              className="px-3 py-2 text-sm text-muted-foreground"
            >
              Searching conversations…
            </p>
          ) : search.error ? (
            <p role="alert" className="px-3 py-2 text-sm text-destructive">
              Couldn’t search conversations. Change the query or reopen the
              palette to try again.
            </p>
          ) : (
            <CommandEmpty className="text-base">No matches found.</CommandEmpty>
          )}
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
          <CommandGroup
            heading={query.trim() ? "Conversations" : "Recent conversations"}
          >
            {conversations.map((conversation) => (
              <CommandItem
                className="text-base"
                key={conversation.id}
                value={`${conversationPrefix}${conversation.id}`}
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
