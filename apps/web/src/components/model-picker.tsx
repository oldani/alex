import { useRef, useState } from "react";
import { ChevronsUpDown } from "lucide-react";
import { defaultFilter } from "cmdk";
import { useProviders } from "@/features/providers/use-providers";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Command,
  CommandInput,
  CommandList,
  CommandGroup,
  CommandItem,
  CommandEmpty,
} from "@/components/ui/command";
import type { ModelInfo } from "../../../backend/plugins/providers/contract";
import type {
  ModelSelection,
  ThinkingLevel,
} from "../../../backend/plugins/settings/contract";
import {
  capitalize,
  modelKey,
  selection,
} from "@/features/providers/model-selection";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectItem,
} from "@/components/ui/select";
export function ModelPicker({
  models,
  value,
  onChange,
  label = "Agent model",
  disabled = false,
  placeholder = "Model",
}: {
  models: ModelInfo[];
  value: ModelSelection | null;
  onChange: (model: ModelSelection | null) => void;
  label?: string;
  disabled?: boolean;
  placeholder?: string;
}) {
  const { providers } = useProviders();
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const byKey = new Map(models.map((m) => [modelKey(selection(m)), m]));
  const selectedKey = value ? modelKey(value) : undefined;
  const selected = selectedKey ? byKey.get(selectedKey) : undefined;
  const groups = (providers ?? [])
    .map((provider) => ({
      ...provider,
      models: models.filter((model) => model.provider === provider.id),
    }))
    .filter((group) => group.models.length > 0);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-w-0 max-w-full justify-between"
          />
        }
        role="combobox"
        aria-label={label}
        aria-expanded={open}
        disabled={disabled}
      >
        <span className="truncate">{selected?.name ?? placeholder}</span>
        <ChevronsUpDown data-icon="inline-end" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        initialFocus={input}
        className="w-96 max-w-[calc(100vw-2rem)] p-0"
      >
        <Command
          label={label}
          // Keep registry order even when multiple groups match a fuzzy search.
          filter={(value, search, keywords) =>
            defaultFilter(value, search, keywords) > 0 ? 1 : 0
          }
        >
          <CommandInput
            ref={input}
            placeholder="Search models"
            aria-label="Search models"
          />
          <CommandList className="max-h-[min(18rem,calc(var(--available-height)-3rem))]">
            <CommandEmpty>No models found. Try another search.</CommandEmpty>
            {groups.map((group) => (
              <CommandGroup key={group.id} heading={group.name}>
                {group.models.map((model) => {
                  const key = modelKey(selection(model));
                  return (
                    <CommandItem
                      key={key}
                      value={`${group.name} ${model.name} ${model.id}`}
                      data-checked={selectedKey === key}
                      onSelect={() => {
                        const next = byKey.get(key);
                        if (next) {
                          onChange(selection(next));
                          setOpen(false);
                        }
                      }}
                    >
                      <span className="min-w-0 break-words">{model.name}</span>
                    </CommandItem>
                  );
                })}
              </CommandGroup>
            ))}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
export function ThinkingPicker({
  levels,
  value,
  onChange,
  label = "Thinking level",
  disabled = false,
}: {
  levels: readonly ThinkingLevel[];
  value: ThinkingLevel | null;
  onChange: (value: ThinkingLevel) => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <Select
      items={levels.map((value) => ({ value, label: capitalize(value) }))}
      value={value}
      disabled={disabled}
      onValueChange={(v) => {
        const level = levels.find((l) => l === v);
        if (level) onChange(level);
      }}
    >
      <SelectTrigger aria-label={label} size="sm">
        <SelectValue placeholder="Thinking" />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {levels.map((level) => (
            <SelectItem key={level} value={level}>
              {capitalize(level)}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
