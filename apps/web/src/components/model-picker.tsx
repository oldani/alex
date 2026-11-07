import type { ModelInfo, ModelSelection } from "@alex/protocol";
import {
  modelKey,
  selection,
  capitalize,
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
  allowAutomatic = false,
}: {
  models: ModelInfo[];
  value: ModelSelection | null;
  onChange: (model: ModelSelection | null) => void;
  label?: string;
  disabled?: boolean;
  allowAutomatic?: boolean;
}) {
  const groups = [...new Set(models.map((m) => m.provider))];
  const items = models.map((m) => ({
    value: modelKey(selection(m)),
    label: m.name,
  }));
  if (allowAutomatic)
    items.unshift({ value: "automatic", label: "First available model" });
  return (
    <Select
      items={items}
      value={value ? modelKey(value) : "automatic"}
      disabled={disabled}
      onValueChange={(key) => {
        if (key === "automatic") onChange(null);
        const model = models.find((m) => modelKey(selection(m)) === key);
        if (model) onChange(selection(model));
      }}
    >
      <SelectTrigger aria-label={label} size="sm">
        <SelectValue placeholder="Choose a model" />
      </SelectTrigger>
      <SelectContent>
        {allowAutomatic && (
          <SelectGroup>
            <SelectItem value="automatic">First available model</SelectItem>
          </SelectGroup>
        )}
        {groups.map((provider) => (
          <SelectGroup key={provider}>
            <SelectLabel>{capitalize(provider)}</SelectLabel>
            {models
              .filter((m) => m.provider === provider)
              .map((m) => (
                <SelectItem
                  key={modelKey(selection(m))}
                  value={modelKey(selection(m))}
                >
                  {m.name}
                </SelectItem>
              ))}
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
  levels: readonly string[];
  value: string;
  onChange: (value: string) => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <Select
      items={levels.map((value) => ({ value, label: capitalize(value) }))}
      value={value}
      disabled={disabled}
      onValueChange={(v) => {
        if (v !== null) onChange(v);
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
