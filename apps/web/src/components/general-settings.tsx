import type { ReactNode } from "react";
import { X } from "lucide-react";
import type { ModelInfo } from "@plugins/providers/contract";
import { useProviders } from "@/features/providers/use-providers";
import { clampThinking, findModel } from "@/features/providers/model-selection";
import { ModelThinkingPicker } from "@/components/model-thinking-picker";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldDescription,
} from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
/** A picker with a button that returns it to blank. */
function Clearable({
  label,
  onClear,
  children,
}: {
  label: string;
  onClear?: (() => void) | false;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      {children}
      {onClear && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          onClick={onClear}
        >
          <X />
        </Button>
      )}
    </div>
  );
}
export function GeneralSettings() {
  const {
    models,
    settings,
    providersError,
    settingsError,
    reload,
    patchSettings,
    saving: pending,
    saveError: error,
  } = useProviders();
  const loadError = settingsError || providersError;
  if (loadError)
    return (
      <div role="alert" className="mt-6 flex flex-col gap-3">
        <p className="text-sm">{loadError}</p>
        <Button variant="outline" onClick={reload}>
          Try again
        </Button>
      </div>
    );
  if (!settings || !models)
    return (
      <p role="status" className="mt-6">
        <Spinner />
        Loading defaults…
      </p>
    );
  const save = patchSettings;
  const selected = findModel(models, settings.defaultModel);
  // Switching the default model carries the default level over, clamped to what the model supports.
  const levelFor = (model: ModelInfo) =>
    clampThinking(model.thinkingLevels, settings.defaultThinking ?? "medium");
  return (
    <FieldGroup className="mt-6 max-w-2xl">
      <Field>
        <FieldLabel>Default model and thinking</FieldLabel>
        <Clearable
          label="Clear default model and thinking"
          onClear={
            !!(settings.defaultModel || settings.defaultThinking) &&
            (() => save({ defaultModel: null, defaultThinking: null }))
          }
        >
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
        </Clearable>
        <FieldDescription>
          Used for new conversations. Leave blank to choose for each
          conversation.
        </FieldDescription>
        {settings.defaultModel && !selected && (
          <FieldDescription>
            The saved default is currently unavailable. Connect its provider or
            choose another model.
          </FieldDescription>
        )}
      </Field>
      <Field>
        <FieldLabel>Thinking blocks</FieldLabel>
        <Button
          variant="outline"
          aria-pressed={settings.showThinking}
          onClick={() => save({ showThinking: !settings.showThinking })}
        >
          {settings.showThinking
            ? "Expanded by default"
            : "Collapsed by default"}
        </Button>
        <FieldDescription>
          Toggle all thinking blocks with ⌘⇧H (Ctrl+Shift+H on Windows/Linux).
        </FieldDescription>
      </Field>
      <p role="status" className="text-sm text-muted-foreground">
        {pending ? "Saving…" : ""}
      </p>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </FieldGroup>
  );
}
