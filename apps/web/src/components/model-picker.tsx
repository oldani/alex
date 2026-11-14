import { useRef, useState } from "react";
import { ChevronsUpDown } from "lucide-react";
import { defaultFilter } from "cmdk";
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
  findModel,
  modelKey,
  selection,
  thinkingLabel,
} from "@/features/providers/model-selection";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectGroup,
  SelectItem,
} from "@/components/ui/select";
/** Groups models by provider, keeping the server's order (registry order, then name). */
function byProvider(models: readonly ModelInfo[]) {
  const groups = new Map<string, ModelInfo[]>();
  for (const model of models)
    groups.set(model.provider, [...(groups.get(model.provider) ?? []), model]);
  return [...groups.values()];
}
// Matches but never reorders, so groups keep registry order while searching.
const keepOrder = (value: string, search: string, keywords?: string[]) =>
  defaultFilter(value, search, keywords) > 0 ? 1 : 0;
export function ModelPicker({
  models,
  value,
  onChange,
  label = "Agent model",
  disabled = false,
  placeholder = "Model",
}: {
  models: readonly ModelInfo[];
  value: ModelSelection | null;
  onChange: (model: ModelSelection) => void;
  label?: string;
  disabled?: boolean;
  placeholder?: string;
}) {
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const selectedKey = value ? modelKey(value) : undefined;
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
        <span className="truncate">
          {findModel(models, value)?.name ?? placeholder}
        </span>
        <ChevronsUpDown data-icon="inline-end" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        initialFocus={input}
        className="w-96 max-w-[calc(100vw-2rem)] p-0"
      >
        <Command label={label} filter={keepOrder}>
          <CommandInput
            ref={input}
            placeholder="Search models"
            aria-label="Search models"
          />
          <CommandList className="max-h-[min(18rem,calc(var(--available-height)-3rem))]">
            <CommandEmpty>No models found. Try another search.</CommandEmpty>
            {open &&
              byProvider(models).map((group) => (
                <CommandGroup
                  key={group[0]?.provider}
                  heading={group[0]?.providerName}
                >
                  {group.map((model) => {
                    const key = modelKey(selection(model));
                    return (
                      <CommandItem
                        key={key}
                        value={`${model.providerName} ${model.name} ${model.id}`}
                        data-checked={selectedKey === key}
                        onSelect={() => {
                          onChange(selection(model));
                          setOpen(false);
                        }}
                      >
                        <span className="min-w-0 break-words">
                          {model.name}
                        </span>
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
      items={levels.map((value) => ({ value, label: thinkingLabel(value) }))}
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
              {thinkingLabel(level)}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
