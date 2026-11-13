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
  SelectLabel,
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
  const byKey = new Map(models.map((m) => [modelKey(selection(m)), m]));
  const groups = new Map<string, ModelInfo[]>();
  for (const m of models)
    groups.set(m.provider, [...(groups.get(m.provider) ?? []), m]);
  // `items` lets the trigger show the label of the selected value.
  const items = [...[...byKey].map(([value, m]) => ({ value, label: m.name }))];
  return (
    <Select
      items={items}
      value={value ? modelKey(value) : null}
      disabled={disabled}
      onValueChange={(key) => {
        const model = key === null ? undefined : byKey.get(key);
        if (model) onChange(selection(model));
      }}
    >
      <SelectTrigger aria-label={label} size="sm">
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {[...groups].map(([provider, group]) => (
          <SelectGroup key={provider}>
            <SelectLabel>{capitalize(provider)}</SelectLabel>
            {group.map((m) => {
              const key = modelKey(selection(m));
              return (
                <SelectItem key={key} value={key}>
                  {m.name}
                </SelectItem>
              );
            })}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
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
