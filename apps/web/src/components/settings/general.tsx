import { X } from "@lucide/solid";
import type { ModelInfo } from "@plugins/providers/contract";
import {
  defaults,
  type SettingChange,
  type SettingsValues,
} from "@plugins/settings/contract";
import {
  action,
  createMemo,
  createOptimisticStore,
  createSignal,
  For,
  Show,
  until,
  useContext,
} from "solid-js";
import { ModelPicker } from "@/components/composer/model-picker";
import { IconButton } from "@/components/ui/icon-button";
import {
  SegmentedControl,
  SegmentedControlItem,
} from "@/components/ui/segmented-control";
import { Switch } from "@/components/ui/switch";
import type { AppData } from "@/data/app-data";
import { errorText } from "@/lib/errors";
import { AppStateContext } from "@/state/app-state";
import { textSizes, type TextSize } from "@/state/text-size";
import {
  clampThinking,
  sameModel,
  type ModelChoice,
} from "@/state/model-choice";
import { DeleteSettled } from "./delete-settled";
import { ErrorLine, SettingGroup, SettingRow } from "./row";

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

/** Settings that show a change at once and roll back with an inline error when the server refuses it. */
export function createSettingsForm(data: AppData) {
  const [error, setError] = createSignal("");
  const [values, setValues] = createOptimisticStore<SettingsValues>(
    () => ({ ...(data.settings.values() ?? defaults) }),
    null,
  );
  const save = action(function* (changes: SettingChange[]) {
    setError("");
    setValues((draft) => {
      for (const change of changes)
        (draft as Record<string, unknown>)[change.key] = change.value;
    });
    try {
      for (const change of changes) yield data.settings.set(change);
    } catch (failure) {
      setError(errorText(failure));
      return;
    }
    // Holds the guess until the server's push shows it.
    yield until(
      () => {
        const now = data.settings.values() as
          | Record<string, unknown>
          | undefined;
        return changes.every((change) => same(now?.[change.key], change.value));
      },
      { timeout: 5000 },
    ).catch(() => {});
  });
  return { values, save, error };
}

const queueModes = [
  { value: "one-at-a-time", label: "One at a time" },
  { value: "all", label: "All at once" },
] as const;

export function GeneralSettings() {
  const state = useContext(AppStateContext);
  const form = createSettingsForm(state.data);
  const values = () => form.values;
  const models = () => state.data.providers.models();
  const selected = createMemo(() => {
    const wanted = values().defaultModel;
    return wanted
      ? models()?.find((info) => sameModel(info, wanted))
      : undefined;
  });
  const levelFor = (info: ModelInfo) =>
    clampThinking(info.thinkingLevels, values().defaultThinking ?? "medium");
  const defaults: ModelChoice = {
    models,
    model: selected,
    thinking: () => {
      const info = selected();
      return info ? levelFor(info) : null;
    },
    levelFor,
    choose: (model, level) =>
      form.save([
        { key: "defaultModel", value: model },
        { key: "defaultThinking", value: level ?? null },
      ]),
    openProviders: () => state.dialogs.openSettings("providers"),
  };
  return (
    <>
      <ErrorLine>{form.error()}</ErrorLine>
      <SettingGroup
        title="New conversations"
        description={
          values().defaultModel && models() && !selected()
            ? "The saved default is unavailable. Connect its provider or choose another model."
            : "Leave the model blank to choose one for each conversation."
        }
      >
        <SettingRow label="Default model and thinking">
          <ModelPicker
            models={defaults}
            name="Default model and thinking"
            placeholder="Choose for each conversation"
            side="bottom"
            class="font-normal text-subtle-foreground"
          />
          <Show when={values().defaultModel || values().defaultThinking}>
            <IconButton
              label="Clear default model and thinking"
              size="sm"
              onClick={() =>
                form.save([
                  { key: "defaultModel", value: null },
                  { key: "defaultThinking", value: null },
                ])
              }
            >
              <X />
            </IconButton>
          </Show>
        </SettingRow>
      </SettingGroup>
      <SettingGroup title="While the agent works">
        <SettingRow
          label="Tool execution"
          description="Several tool calls from one answer. Applies from the next turn."
        >
          <SegmentedControl
            aria-label="Tool execution"
            value={values().toolExecution}
            onValueChange={(value) =>
              value &&
              form.save([
                {
                  key: "toolExecution",
                  value: value as SettingsValues["toolExecution"],
                },
              ])
            }
          >
            <SegmentedControlItem value="parallel">
              Parallel
            </SegmentedControlItem>
            <SegmentedControlItem value="sequential">
              Sequential
            </SegmentedControlItem>
          </SegmentedControl>
        </SettingRow>
        <SettingRow
          label="Steering messages"
          description="Sent while it works. They arrive after its current tool calls."
        >
          <QueueMode
            label="Steering messages"
            value={values().steeringMode}
            onChange={(value) => form.save([{ key: "steeringMode", value }])}
          />
        </SettingRow>
        <SettingRow
          label="Follow-up messages"
          description="Queued with Alt+Enter. They arrive after it finishes."
        >
          <QueueMode
            label="Follow-up messages"
            value={values().followUpMode}
            onChange={(value) => form.save([{ key: "followUpMode", value }])}
          />
        </SettingRow>
      </SettingGroup>
      <SettingGroup
        title="Display"
        description="Compaction summarizes older messages near the model’s context window. When off, a long conversation can outgrow it."
      >
        <TextSizeRow />
        <SettingRow label="Expand thinking blocks">
          <Switch
            aria-label="Expand thinking blocks"
            checked={values().showThinking}
            onCheckedChange={(checked) =>
              form.save([{ key: "showThinking", value: checked }])
            }
          />
        </SettingRow>
        <SettingRow label="Automatic compaction">
          <Switch
            aria-label="Automatic compaction"
            checked={values().compaction}
            onCheckedChange={(checked) =>
              form.save([{ key: "compaction", value: checked }])
            }
          />
        </SettingRow>
      </SettingGroup>
      <SettingGroup title="Conversations">
        <DeleteSettled />
      </SettingGroup>
    </>
  );
}

/** Applies at once, on this device only: it lives in the browser, not in the server's settings. */
function TextSizeRow() {
  const textSize = useContext(AppStateContext).textSize;
  const current = () =>
    textSizes.find((size) => size.value === textSize.size())?.label;
  return (
    <SettingRow
      label="Text size"
      description={`${current()}, on this device only`}
    >
      <SegmentedControl
        aria-label="Text size"
        value={textSize.size()}
        onValueChange={(value) => value && textSize.set(value as TextSize)}
      >
        <For each={textSizes}>
          {(size) => (
            <SegmentedControlItem
              value={size.value}
              aria-label={size.label}
              class="w-8 px-0 pointer-coarse:w-11"
            >
              <span
                aria-hidden="true"
                style={{ "font-size": `${size.scale * 0.8125}rem` }}
              >
                A
              </span>
            </SegmentedControlItem>
          )}
        </For>
      </SegmentedControl>
    </SettingRow>
  );
}

function QueueMode(props: {
  label: string;
  value: SettingsValues["steeringMode"];
  onChange: (value: SettingsValues["steeringMode"]) => void;
}) {
  return (
    <SegmentedControl
      aria-label={props.label}
      value={props.value}
      onValueChange={(value) =>
        value && props.onChange(value as SettingsValues["steeringMode"])
      }
    >
      <For each={queueModes}>
        {(mode) => (
          <SegmentedControlItem value={mode.value}>
            {mode.label}
          </SegmentedControlItem>
        )}
      </For>
    </SegmentedControl>
  );
}
