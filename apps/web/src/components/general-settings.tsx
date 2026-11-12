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
import { SearchIndexSettings } from "@/components/search-index-settings";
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
        <ModelPicker
          label="Default model"
          models={models}
          value={settings.defaultModel}
          allowAutomatic
          onChange={(next) =>
            save({
              defaultModel: next,
              defaultThinking: clampThinking(
                findModel(models, next)?.thinkingLevels ?? levels,
                settings.defaultThinking,
              ),
            })
          }
        />
        <FieldDescription>
          Used for new conversations. If unavailable, Alex uses the first
          connected model.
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
        <ThinkingPicker
          label="Default thinking"
          levels={levels}
          value={clampThinking(levels, settings.defaultThinking)}
          onChange={(value) => save({ defaultThinking: value })}
        />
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
      <SearchIndexSettings />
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
