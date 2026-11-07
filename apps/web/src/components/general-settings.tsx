import { useState } from "react";
import type { UserSettings } from "@alex/protocol";
import { compile } from "@earendil-works/pi-schema";
import {
  useModels,
  useSettings,
  message,
} from "@/features/providers/use-providers";
import { thinkingSchema } from "@/features/providers/schemas";
import {
  clampThinking,
  THINKING_LEVELS,
} from "@/features/providers/model-selection";
import { ModelPicker, ThinkingPicker } from "@/components/model-picker";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldDescription,
} from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
const thinkingValidator = compile(thinkingSchema);
export function GeneralSettings() {
  const { models, error: loadError, reload } = useModels();
  const { settings, patchSettings } = useSettings();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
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
  async function save(patch: Partial<UserSettings>) {
    setPending(true);
    setError("");
    setSaved(false);
    try {
      await patchSettings(patch);
      setSaved(true);
    } catch (error) {
      setError(message(error));
    } finally {
      setPending(false);
    }
  }
  const selected = models.find(
    (m) =>
      m.provider === settings.defaultModel?.provider &&
      m.id === settings.defaultModel.modelId,
  );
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
          disabled={pending}
          onChange={(next) => {
            const model = models.find(
              (m) => m.provider === next?.provider && m.id === next.modelId,
            );
            const thinking = clampThinking(
              model?.thinkingLevels ?? levels,
              settings.defaultThinking,
            );
            if (thinkingValidator.check(thinking))
              void save({ defaultModel: next, defaultThinking: thinking });
          }}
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
          disabled={pending}
          onChange={(value) => {
            if (thinkingValidator.check(value))
              void save({ defaultThinking: value });
          }}
        />
      </Field>
      {pending && (
        <p role="status" className="text-sm">
          <Spinner />
          Saving defaults…
        </p>
      )}
      {saved && (
        <p role="status" className="text-sm text-muted-foreground">
          Defaults saved
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </FieldGroup>
  );
}
