import { useEffect, useRef } from "react";
import {
  File,
  Folder,
  Sparkles,
  SquareSlash,
  TerminalSquare,
} from "lucide-react";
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
  icon: "file" | "directory" | "builtin" | "template" | "skill";
};
const icons = {
  file: File,
  directory: Folder,
  builtin: TerminalSquare,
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
    <div
      id={id}
      className="absolute inset-x-0 bottom-full z-30 mb-2 overflow-hidden border bg-popover shadow-md"
    >
      <Command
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
            <CommandEmpty className="flex items-center justify-center gap-2 py-4 text-xs text-muted-foreground">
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
                    // Keep focus in the textarea.
                    onMouseDown={(event) => event.preventDefault()}
                    onSelect={() => onSelect(index)}
                  >
                    <Icon className="text-muted-foreground" />
                    <span className="shrink-0 font-medium">{item.label}</span>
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
        <p className="border-t px-2 py-1.5 text-xs text-muted-foreground">
          {footer}
        </p>
      )}
    </div>
  );
}
