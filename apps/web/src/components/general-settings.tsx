import type { ReactNode } from "react";
import { X } from "lucide-react";
import type { ModelInfo } from "@plugins/providers/contract";
import { useProviders } from "@/features/providers/use-providers";
import { clampThinking, findModel } from "@/features/providers/model-selection";
import { ModelThinkingPicker } from "@/components/model-thinking-picker";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet,
} from "@/components/ui/field";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

const queueModes = { "one-at-a-time": "One at a time", all: "All at once" };

/** One of a few labeled options; the selection can't be cleared. */
function Choice<T extends string>({
  label,
  description,
  value,
  options,
  onChange,
}: {
  label: string;
  description: ReactNode;
  value: T;
  options: Record<T, string>;
  onChange: (value: T) => void;
}) {
  return (
    <Field orientation="responsive">
      <FieldContent>
        <FieldLabel>{label}</FieldLabel>
        <FieldDescription>{description}</FieldDescription>
      </FieldContent>
      <ToggleGroup
        variant="outline"
        size="sm"
        spacing={0}
        aria-label={label}
        value={[value]}
        onValueChange={(next) => {
          if (next[0] && next[0] !== value) onChange(next[0] as T);
        }}
      >
        {(Object.entries(options) as [T, string][]).map(([option, text]) => (
          <ToggleGroupItem
            key={option}
            value={option}
            className="aria-pressed:bg-primary aria-pressed:text-primary-foreground"
          >
            {text}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </Field>
  );
}

function Toggle({
  id,
  label,
  description,
  checked,
  onChange,
}: {
  id: string;
  label: string;
  description: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <Field orientation="horizontal">
      <FieldContent>
        <FieldLabel htmlFor={id}>{label}</FieldLabel>
        <FieldDescription>{description}</FieldDescription>
      </FieldContent>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </Field>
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
      <p role="status" className="flex items-center gap-2 text-sm">
        <Spinner />
        Loading defaults…
      </p>
    );
  const selected = findModel(models, settings.defaultModel);
  // Switching the default model carries the default level over, clamped to what the model supports.
  const levelFor = (model: ModelInfo) =>
    clampThinking(model.thinkingLevels, settings.defaultThinking ?? "medium");
  return (
    <FieldGroup>
      {saveError && (
        <Alert variant="destructive">
          <AlertDescription>{saveError}</AlertDescription>
        </Alert>
      )}
      <FieldSet>
        <FieldLegend>New conversations</FieldLegend>
        <Field>
          <FieldLabel>Default model and thinking</FieldLabel>
          <div className="flex min-w-0 items-center gap-2">
            <ModelThinkingPicker
              label="Default model and thinking"
              placeholder="Choose for each conversation"
              variant="outline"
              side="bottom"
              align="start"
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
          </div>
          <FieldDescription>
            {settings.defaultModel && !selected
              ? "The saved default is unavailable. Connect its provider or choose another model."
              : "Used for new conversations. Leave blank to choose for each conversation."}
          </FieldDescription>
        </Field>
      </FieldSet>
      <FieldSeparator />
      <FieldSet>
        <FieldLegend>While the agent works</FieldLegend>
        <FieldGroup>
          <Choice
            label="Tool execution"
            description="How it runs several tool calls from one answer. Applies from the next turn."
            value={settings.toolExecution}
            options={{ parallel: "Parallel", sequential: "Sequential" }}
            onChange={(toolExecution) => save({ toolExecution })}
          />
          <Choice
            label="Steering messages"
            description="Sent while it works. They arrive after its current tool calls."
            value={settings.steeringMode}
            options={queueModes}
            onChange={(steeringMode) => save({ steeringMode })}
          />
          <Choice
            label="Follow-up messages"
            description="Queued with Alt+Enter. They arrive after it finishes."
            value={settings.followUpMode}
            options={queueModes}
            onChange={(followUpMode) => save({ followUpMode })}
          />
        </FieldGroup>
      </FieldSet>
      <FieldSeparator />
      <FieldSet>
        <FieldLegend>Conversations</FieldLegend>
        <FieldGroup>
          <Toggle
            id="settings-show-thinking"
            label="Expand thinking blocks"
            description={
              <>
                Show each answer’s reasoning open.
                <span data-key-hints>
                  {" "}
                  Toggle all with ⌘⇧H (Ctrl+Shift+H on Windows/Linux).
                </span>
              </>
            }
            checked={settings.showThinking}
            onChange={(showThinking) => save({ showThinking })}
          />
          <Toggle
            id="settings-compaction"
            label="Automatic compaction"
            description="Summarizes older messages when a conversation nears its model’s context window. When off, a long conversation can outgrow the window."
            checked={settings.compaction}
            onChange={(compaction) => save({ compaction })}
          />
        </FieldGroup>
      </FieldSet>
    </FieldGroup>
  );
}
