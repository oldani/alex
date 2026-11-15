import { X } from "lucide-react";
import type { ModelInfo } from "@plugins/providers/contract";
import { useProviders } from "@/features/providers/use-providers";
import { clampThinking, findModel } from "@/features/providers/model-selection";
import { ModelThinkingPicker } from "@/components/model-thinking-picker";
import { SettingsGroup } from "@/components/settings-section";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemFooter,
  ItemTitle,
} from "@/components/ui/item";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const queueModes = { "one-at-a-time": "One at a time", all: "All at once" };

/** A setting with a few options: its name and hint, then pills with the active one filled. */
function Choice<T extends string>({
  label,
  hint,
  value,
  options,
  onChange,
}: {
  label: string;
  hint: string;
  value: T;
  options: Record<T, string>;
  onChange: (value: T) => void;
}) {
  return (
    <Item className="gap-y-2!">
      <ItemContent>
        <ItemTitle>{label}</ItemTitle>
        <ItemDescription>{hint}</ItemDescription>
      </ItemContent>
      <ItemFooter>
        <ToggleGroup
          spacing={0}
          size="sm"
          aria-label={label}
          value={[value]}
          onValueChange={(next) => {
            if (next[0] && next[0] !== value) onChange(next[0] as T);
          }}
          className="rounded-full border bg-background p-0.5 dark:bg-input/30"
        >
          {(Object.entries(options) as [T, string][]).map(([option, text]) => (
            <ToggleGroupItem
              key={option}
              value={option}
              className="h-7 rounded-full! px-3! text-[13px] font-normal text-muted-foreground hover:bg-transparent aria-pressed:bg-primary aria-pressed:font-medium aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary"
            >
              {text}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </ItemFooter>
    </Item>
  );
}

function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <Item>
      <ItemContent>
        <ItemTitle>{label}</ItemTitle>
      </ItemContent>
      <ItemActions>
        <Switch
          aria-label={label}
          checked={checked}
          onCheckedChange={onChange}
        />
      </ItemActions>
    </Item>
  );
}

export function GeneralSettings() {
  const {
    models,
    settings,
    providersError,
    settingsError,
    reload,
    patchSettings: save,
    saveError,
  } = useProviders();
  const loadError = settingsError || providersError;
  if (loadError)
    return (
      <Alert variant="destructive">
        <AlertDescription className="flex flex-col items-start gap-3">
          {loadError}
          <Button variant="outline" onClick={reload}>
            Try again
          </Button>
        </AlertDescription>
      </Alert>
    );
  if (!settings || !models)
    return (
      <p
        role="status"
        className="flex items-center gap-2 px-1 text-sm text-muted-foreground"
      >
        <Spinner />
        Loading defaults…
      </p>
    );
  const selected = findModel(models, settings.defaultModel);
  // Switching the default model carries the default level over, clamped to what the model supports.
  const levelFor = (model: ModelInfo) =>
    clampThinking(model.thinkingLevels, settings.defaultThinking ?? "medium");
  return (
    <>
      {saveError && (
        <Alert variant="destructive">
          <AlertDescription>{saveError}</AlertDescription>
        </Alert>
      )}
      <SettingsGroup
        title="New conversations"
        description={
          settings.defaultModel && !selected
            ? "The saved default is unavailable. Connect its provider or choose another model."
            : "Leave the model blank to choose one for each conversation."
        }
      >
        <Item>
          <ItemContent>
            <ItemTitle>Model</ItemTitle>
          </ItemContent>
          <ItemActions className="min-w-0 gap-0 [&_button]:font-normal [&_button]:text-muted-foreground">
            <ModelThinkingPicker
              label="Default model and thinking"
              placeholder="Choose for each conversation"
              side="bottom"
              align="end"
              models={models}
              value={selected}
              thinking={selected ? levelFor(selected) : null}
              thinkingFor={levelFor}
              onChange={(next, level) =>
                save({ defaultModel: next, defaultThinking: level ?? null })
              }
            />
            {(settings.defaultModel || settings.defaultThinking) && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Clear default model and thinking"
                onClick={() =>
                  save({ defaultModel: null, defaultThinking: null })
                }
              >
                <X />
              </Button>
            )}
          </ItemActions>
        </Item>
      </SettingsGroup>
      <SettingsGroup title="While the agent works">
        <Choice
          label="Tool execution"
          hint="Several tool calls from one answer. Applies from the next turn."
          value={settings.toolExecution}
          options={{ parallel: "Parallel", sequential: "Sequential" }}
          onChange={(toolExecution) => save({ toolExecution })}
        />
        <Choice
          label="Steering messages"
          hint="Sent while it works. They arrive after its current tool calls."
          value={settings.steeringMode}
          options={queueModes}
          onChange={(steeringMode) => save({ steeringMode })}
        />
        <Choice
          label="Follow-up messages"
          hint="Queued with Alt+Enter. They arrive after it finishes."
          value={settings.followUpMode}
          options={queueModes}
          onChange={(followUpMode) => save({ followUpMode })}
        />
      </SettingsGroup>
      <SettingsGroup
        description={
          <>
            Compaction summarizes older messages near the model’s context
            window. When off, a long conversation can outgrow it.
            <span data-key-hints>
              {" "}
              Toggle all thinking blocks with ⌘⇧H (Ctrl+Shift+H on
              Windows/Linux).
            </span>
          </>
        }
      >
        <Toggle
          label="Expand thinking blocks"
          checked={settings.showThinking}
          onChange={(showThinking) => save({ showThinking })}
        />
        <Toggle
          label="Automatic compaction"
          checked={settings.compaction}
          onChange={(compaction) => save({ compaction })}
        />
      </SettingsGroup>
    </>
  );
}
