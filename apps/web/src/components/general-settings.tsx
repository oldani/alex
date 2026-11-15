import { ChevronsUpDown } from "lucide-react";
import { cn } from "cn";
import type { ModelInfo } from "@plugins/providers/contract";
import type { ThinkingLevel } from "@plugins/settings/contract";
import { useProviders } from "@/features/providers/use-providers";
import {
  clampThinking,
  findModel,
  modelKey,
  pickable,
  selection,
} from "@/features/providers/model-selection";
import {
  SettingsGroup,
  SettingsPills,
  SettingsSwitchRow,
} from "@/components/settings-list";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

const queueModes = { "one-at-a-time": "One at a time", all: "All at once" };
const thinkingName = (level: ThinkingLevel) =>
  `${level[0]?.toUpperCase()}${level.slice(1)}`;

/** One setting: its name and hint above (or beside, on wide screens) its control. */
function ChoiceRow({
  title,
  hint,
  children,
}: {
  title: string;
  hint: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-2 px-4 py-2.5">
      <div className="flex flex-col gap-0.5">
        <span className="text-[15px]">{title}</span>
        <span className="text-xs leading-relaxed text-muted-foreground">
          {hint}
        </span>
      </div>
      {children}
    </div>
  );
}

/** The model as a native picker over the whole row, its thinking as chips under it. */
function DefaultModel() {
  const { models = [], settings, patchSettings } = useProviders();
  if (!settings) return null;
  const selected = findModel(models, settings.defaultModel);
  const choices = pickable(models, selected);
  const groups = [...new Set(choices.map((m) => m.provider))].map((id) =>
    choices.filter((m) => m.provider === id),
  );
  // A new model keeps the default level, clamped to what it supports.
  const levelFor = (model: ModelInfo) =>
    clampThinking(model.thinkingLevels, settings.defaultThinking ?? "medium");
  const level = selected ? levelFor(selected) : null;
  const missing = settings.defaultModel && !selected;
  const thinks = selected?.thinkingLevels.some((l) => l !== "off");
  return (
    <>
      <div className="relative flex min-h-11 items-center gap-3 px-4 transition-colors duration-100 ease-out has-[select:active]:bg-muted has-[select:focus-visible]:bg-muted">
        <span className="flex-1 text-[15px]">Model</span>
        <span
          className={cn(
            "min-w-0 truncate text-sm text-muted-foreground",
            missing && "text-destructive",
          )}
        >
          {selected?.name ??
            (missing ? "Unavailable" : "Choose for each conversation")}
        </span>
        <ChevronsUpDown
          aria-hidden="true"
          className="size-4 shrink-0 text-muted-foreground/70"
        />
        <select
          aria-label="Default model"
          value={settings.defaultModel ? modelKey(settings.defaultModel) : ""}
          onChange={(event) => {
            const model = choices.find(
              (m) => modelKey(selection(m)) === event.target.value,
            );
            patchSettings(
              model
                ? {
                    defaultModel: selection(model),
                    defaultThinking: levelFor(model),
                  }
                : { defaultModel: null, defaultThinking: null },
            );
          }}
          className="absolute inset-0 w-full cursor-pointer appearance-none opacity-0"
        >
          <option value="">Choose for each conversation</option>
          {missing && settings.defaultModel && (
            <option value={modelKey(settings.defaultModel)} disabled>
              Unavailable: {settings.defaultModel.modelId}
            </option>
          )}
          {groups.map((group) => (
            <optgroup key={group[0]?.provider} label={group[0]?.providerName}>
              {group.map((m) => (
                <option key={m.id} value={modelKey(selection(m))}>
                  {m.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>
      {selected && thinks && level && (
        <div className="flex flex-col gap-2 py-2.5">
          <span className="px-4 text-[15px]">Thinking</span>
          <div className="px-4">
            <SettingsPills
              label="Default thinking"
              look="chips"
              value={level}
              options={
                Object.fromEntries(
                  selected.thinkingLevels.map((l) => [l, thinkingName(l)]),
                ) as Partial<Record<ThinkingLevel, string>>
              }
              onChange={(defaultThinking: ThinkingLevel) =>
                patchSettings({ defaultThinking })
              }
            />
          </div>
        </div>
      )}
    </>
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
      <div role="alert" className="flex flex-col items-start gap-3 px-1">
        <p className="text-sm">{loadError}</p>
        <Button variant="outline" onClick={reload}>
          Try again
        </Button>
      </div>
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
  return (
    <>
      {saveError && (
        <p role="alert" className="px-1 text-sm text-destructive">
          {saveError}
        </p>
      )}
      <SettingsGroup
        header="New conversations"
        footer={
          settings.defaultModel && !selected
            ? "The saved default is unavailable. Connect its provider or choose another model."
            : "Leave the model blank to choose one for each conversation."
        }
      >
        <DefaultModel />
      </SettingsGroup>
      <SettingsGroup header="While the agent works">
        <ChoiceRow
          title="Tool execution"
          hint="Several tool calls from one answer. Applies from the next turn."
        >
          <SettingsPills
            label="Tool execution"
            value={settings.toolExecution}
            options={{ parallel: "Parallel", sequential: "Sequential" }}
            onChange={(toolExecution) => save({ toolExecution })}
          />
        </ChoiceRow>
        <ChoiceRow
          title="Steering messages"
          hint="Sent while it works. They arrive after its current tool calls."
        >
          <SettingsPills
            label="Steering messages"
            value={settings.steeringMode}
            options={queueModes}
            onChange={(steeringMode) => save({ steeringMode })}
          />
        </ChoiceRow>
        <ChoiceRow
          title="Follow-up messages"
          hint="Queued with Alt+Enter. They arrive after it finishes."
        >
          <SettingsPills
            label="Follow-up messages"
            value={settings.followUpMode}
            options={queueModes}
            onChange={(followUpMode) => save({ followUpMode })}
          />
        </ChoiceRow>
      </SettingsGroup>
      <SettingsGroup
        footer={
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
        <SettingsSwitchRow
          label="Expand thinking blocks"
          checked={settings.showThinking}
          onChange={(showThinking) => save({ showThinking })}
        />
        <SettingsSwitchRow
          label="Automatic compaction"
          checked={settings.compaction}
          onChange={(compaction) => save({ compaction })}
        />
      </SettingsGroup>
    </>
  );
}
