import { useEffect, useId, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import type { ModelInfo } from "@plugins/providers/contract";
import { useProviders } from "@/features/providers/use-providers";
import { clampThinking, findModel } from "@/features/providers/model-selection";
import { ModelThinkingPicker } from "@/components/model-thinking-picker";
import type { UserSettings } from "@plugins/settings/contract";
import {
  Field,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldDescription,
  FieldSet,
} from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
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
/** One of a few labeled options; the selection can't be cleared. */
function Choice<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: Record<T, string>;
  onChange: (value: T) => void;
}) {
  return (
    <ToggleGroup
      variant="outline"
      aria-label={label}
      value={[value]}
      onValueChange={(next) => {
        if (next[0] && next[0] !== value) onChange(next[0] as T);
      }}
    >
      {(Object.entries(options) as [T, string][]).map(([option, text]) => (
        <ToggleGroupItem key={option} value={option}>
          {text}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
/** A token count that saves on blur or Enter; anything but a whole number ≥ 0 reverts. */
function TokenField({
  label,
  description,
  value,
  onChange,
}: {
  label: string;
  description: string;
  value: number;
  onChange: (value: number) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const next = Number(draft);
    if (draft.trim() === "" || !Number.isInteger(next) || next < 0)
      setDraft(String(value));
    else if (next !== value) onChange(next);
  };
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={0}
        step={1024}
        className="max-w-40"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
        }}
      />
      <FieldDescription>{description}</FieldDescription>
    </Field>
  );
}
const queueModes = { "one-at-a-time": "One at a time", all: "All at once" };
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
  const compaction = settings.compaction;
  const saveCompaction = (patch: Partial<UserSettings["compaction"]>) =>
    save({ compaction: { ...compaction, ...patch } });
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
      <Field>
        <FieldLabel>Tool execution</FieldLabel>
        <Choice
          label="Tool execution"
          value={settings.toolExecution}
          options={{ parallel: "Parallel", sequential: "Sequential" }}
          onChange={(toolExecution) => save({ toolExecution })}
        />
        <FieldDescription>
          How the agent runs several tool calls from one answer. Changes apply
          from the next turn.
        </FieldDescription>
      </Field>
      <Field>
        <FieldLabel>Steering messages</FieldLabel>
        <Choice
          label="Steering messages"
          value={settings.steeringMode}
          options={queueModes}
          onChange={(steeringMode) => save({ steeringMode })}
        />
        <FieldDescription>
          Messages you send while the agent works reach it after its current
          tool calls, one per turn or all together.
        </FieldDescription>
      </Field>
      <Field>
        <FieldLabel>Follow-up messages</FieldLabel>
        <Choice
          label="Follow-up messages"
          value={settings.followUpMode}
          options={queueModes}
          onChange={(followUpMode) => save({ followUpMode })}
        />
        <FieldDescription>
          Messages queued with Alt+Enter reach the agent after it finishes, one
          per run or all together.
        </FieldDescription>
      </Field>
      <FieldSet>
        <FieldLegend>Compaction</FieldLegend>
        <Field>
          <FieldLabel>Automatic compaction</FieldLabel>
          <Button
            variant="outline"
            aria-pressed={compaction.enabled}
            onClick={() => saveCompaction({ enabled: !compaction.enabled })}
          >
            {compaction.enabled ? "On" : "Off"}
          </Button>
          <FieldDescription>
            Summarizes older messages when a conversation nears its model's
            context window. When off, a long conversation can outgrow the
            window.
          </FieldDescription>
        </Field>
        {compaction.enabled && (
          <>
            <TokenField
              label="Reserved tokens"
              description="Room kept free for the answer. Compaction runs before a request once the context passes the window minus this."
              value={compaction.reserveTokens}
              onChange={(reserveTokens) => saveCompaction({ reserveTokens })}
            />
            <TokenField
              label="Recent tokens kept"
              description="About how much of the latest context stays word for word after a summary."
              value={compaction.keepRecentTokens}
              onChange={(keepRecentTokens) =>
                saveCompaction({ keepRecentTokens })
              }
            />
            <TokenField
              label="Background margin"
              description="Starts summarizing in the background this many tokens earlier, so the agent rarely waits. 0 turns it off."
              value={compaction.backgroundTokens}
              onChange={(backgroundTokens) =>
                saveCompaction({ backgroundTokens })
              }
            />
          </>
        )}
      </FieldSet>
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
