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
const AUTOMATIC = "automatic";
export function ModelPicker({
  models,
  value,
  onChange,
  label = "Agent model",
  disabled = false,
  allowAutomatic = false,
  open,
  onOpenChange,
}: {
  models: ModelInfo[];
  value: ModelSelection | null;
  onChange: (model: ModelSelection | null) => void;
  label?: string;
  disabled?: boolean;
  allowAutomatic?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  const byKey = new Map(models.map((m) => [modelKey(selection(m)), m]));
  const groups = new Map<string, ModelInfo[]>();
  for (const m of models)
    groups.set(m.provider, [...(groups.get(m.provider) ?? []), m]);
  // `items` lets the trigger show the label of the selected value.
  const items = [
    ...(allowAutomatic
      ? [{ value: AUTOMATIC, label: "First available model" }]
      : []),
    ...[...byKey].map(([value, m]) => ({ value, label: m.name })),
  ];
  return (
    <Select
      items={items}
      value={value ? modelKey(value) : AUTOMATIC}
      disabled={disabled}
      {...(open !== undefined ? { open } : {})}
      {...(onOpenChange ? { onOpenChange } : {})}
      onValueChange={(key) => {
        if (key === AUTOMATIC) return onChange(null);
        const model = key === null ? undefined : byKey.get(key);
        if (model) onChange(selection(model));
      }}
    >
      <SelectTrigger aria-label={label} size="sm">
        <SelectValue placeholder="Choose a model" />
      </SelectTrigger>
      <SelectContent>
        {allowAutomatic && (
          <SelectGroup>
            <SelectItem value={AUTOMATIC}>First available model</SelectItem>
          </SelectGroup>
        )}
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
  open,
  onOpenChange,
}: {
  levels: readonly ThinkingLevel[];
  value: ThinkingLevel;
  onChange: (value: ThinkingLevel) => void;
  label?: string;
  disabled?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
}) {
  return (
    <Select
      {...(open !== undefined ? { open } : {})}
      {...(onOpenChange ? { onOpenChange } : {})}
      items={levels.map((value) => ({ value, label: capitalize(value) }))}
      value={value}
      disabled={disabled}
      onValueChange={(v) => {
        const level = levels.find((l) => l === v);
        if (level) onChange(level);
      }}
    >
      <SelectTrigger aria-label={label} size="sm">
        <SelectValue />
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
