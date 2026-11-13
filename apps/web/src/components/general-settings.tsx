import { X } from "lucide-react";
import { useProviders } from "@/features/providers/use-providers";
import { THINKING_LEVELS } from "../../../backend/plugins/providers/contract";
import { clampThinking, findModel } from "@/features/providers/model-selection";
import { ModelPicker, ThinkingPicker } from "@/components/model-picker";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldDescription,
} from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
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
  const levels = selected?.thinkingLevels ?? THINKING_LEVELS;
  return (
    <FieldGroup className="mt-6 max-w-2xl">
      <Field>
        <FieldLabel>Default model</FieldLabel>
        <div className="flex min-w-0 items-center gap-2">
          <ModelPicker
            label="Default model"
            models={models}
            value={settings.defaultModel}
            onChange={(next) =>
              save({
                defaultModel: next,
                defaultThinking:
                  settings.defaultThinking === null
                    ? null
                    : clampThinking(
                        findModel(models, next)?.thinkingLevels ?? levels,
                        settings.defaultThinking,
                      ),
              })
            }
          />
          {settings.defaultModel && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Clear default model"
              onClick={() => save({ defaultModel: null })}
            >
              <X />
            </Button>
          )}
        </div>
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
        <FieldLabel>Default thinking</FieldLabel>
        <div className="flex min-w-0 items-center gap-2">
          <ThinkingPicker
            label="Default thinking"
            levels={levels}
            value={
              settings.defaultThinking === null
                ? null
                : clampThinking(levels, settings.defaultThinking)
            }
            onChange={(value) => save({ defaultThinking: value })}
          />
          {settings.defaultThinking !== null && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="Clear default thinking"
              onClick={() => save({ defaultThinking: null })}
            >
              <X />
            </Button>
          )}
        </div>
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
