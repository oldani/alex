import { useEffect, useRef, type RefObject } from "react";
import { Popover } from "@base-ui/react/popover";
import { File, Folder, ListTree, Sparkles, SquareSlash } from "lucide-react";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Spinner } from "@/components/ui/spinner";

export type CompletionItem = {
  id: string;
  label: string;
  detail?: string;
  hint?: string;
  icon: "file" | "directory" | "command" | "template" | "skill";
};
const icons = {
  file: File,
  directory: Folder,
  command: ListTree,
  template: SquareSlash,
  skill: Sparkles,
};

/**
 * The suggestions above the composer. Focus stays in the textarea, which moves the selection with ↑↓ and picks
 * with Enter or Tab; the pointer can pick too.
 */
export function ComposerCompletion({
  id,
  label,
  items,
  selected,
  onSelect,
  onHover,
  loading,
  empty,
  footer,
  anchor,
}: {
  id: string;
  label: string;
  items: CompletionItem[];
  selected: number;
  onSelect: (index: number) => void;
  onHover: (index: number) => void;
  loading: boolean;
  empty: string;
  footer?: string | undefined;
  anchor: RefObject<HTMLTextAreaElement | null>;
}) {
  const list = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll whenever the selection or the items change.
  useEffect(() => {
    list.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  }, [selected, items]);
  const current = items[selected];
  return (
    <Popover.Root open>
      <Popover.Portal>
        <Popover.Positioner
          anchor={anchor}
          side="top"
          align="start"
          sideOffset={8}
          positionMethod="fixed"
          className="z-50 w-(--anchor-width)"
        >
          <Popover.Popup
            id={id}
            aria-label={label}
            initialFocus={false}
            finalFocus={false}
            className="flex max-h-(--available-height) flex-col overflow-hidden border bg-popover shadow-md"
          >
            <Command
              className="min-h-0"
              shouldFilter={false}
              value={current?.id ?? ""}
              onValueChange={(value) => {
                const index = items.findIndex((item) => item.id === value);
                if (index >= 0) onHover(index);
              }}
              label={label}
            >
              <CommandList ref={list} className="max-h-64">
                {items.length === 0 && (
                  <CommandEmpty className="flex items-center justify-center gap-2 py-4 text-sm text-muted-foreground">
                    {loading ? <Spinner /> : empty}
                  </CommandEmpty>
                )}
                {items.length > 0 && (
                  <CommandGroup>
                    {items.map((item, index) => {
                      const Icon = icons[item.icon];
                      return (
                        <CommandItem
                          key={item.id}
                          value={item.id}
                          className="text-base"
                          // Keep focus in the textarea.
                          onMouseDown={(event) => event.preventDefault()}
                          onSelect={() => onSelect(index)}
                        >
                          <Icon className="size-4.5 text-muted-foreground" />
                          <span className="shrink-0 font-medium">
                            {item.label}
                          </span>
                          {item.hint && (
                            <span className="shrink-0 text-muted-foreground">
                              {item.hint}
                            </span>
                          )}
                          {item.detail && (
                            <span className="min-w-0 truncate text-muted-foreground">
                              {item.detail}
                            </span>
                          )}
                        </CommandItem>
                      );
                    })}
                  </CommandGroup>
                )}
              </CommandList>
            </Command>
            {footer && (
              <p className="shrink-0 border-t px-2 py-1.5 text-sm text-muted-foreground">
                {footer}
              </p>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
