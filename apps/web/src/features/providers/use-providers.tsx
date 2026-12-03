import {
  createContext,
  useCallback,
  useContext,
  useState,
  type ReactNode,
} from "react";
import { errorMessage } from "@/lib/api";
import { useOptimisticCall } from "@/lib/optimistic";
import { useWatch } from "@earendil-works/chord/react";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { Providers } from "../../../../backend/plugins/providers/contract";
import { granted } from "@alex/app/v1";
import {
  Settings,
  SETTINGS_OWNER,
} from "../../../../backend/plugins/settings/contract";
import type {
  SettingChange,
  UserSettings,
} from "../../../../backend/plugins/settings/contract";
import { useContract } from "@/lib/chord";
/** A provider's enabled model IDs; `null` enables every model. */
type EnabledChange = { provider: string; modelIds: string[] | null };
// Enabled-model calls report their own failures, by provider.
const ignore = () => {};
function useProviderData() {
  const providers = useContract(Providers, {});
  const settings = useContract(Settings, {});
  const statuses = useWatch(providers.ref?.statuses);
  const storedModels = useWatch(providers.ref?.models);
  const credentialError = useWatch(providers.ref?.error);
  const stored = useWatch(settings.ref?.values);
  const [settingsError, setSettingsError] = useState("");
  const fail = useCallback(
    (error: unknown) => setSettingsError(errorMessage(error)),
    [],
  );
  // Every reader of settings (the composer, the transcript, the settings dialog) sees a change at once.
  const [values, guess, saving] = useOptimisticCall(
    stored,
    (value, patch: Partial<UserSettings>) => value && { ...value, ...patch },
    fail,
  );
  // Enabling a model shows in every picker at once; a failure rolls back and is shown on its provider.
  const [enabledError, setEnabledError] = useState<{
    provider: string;
    message: string;
  }>();
  const [models, guessEnabled] = useOptimisticCall(
    storedModels,
    (value, change: EnabledChange) =>
      value?.map((m) =>
        m.provider === change.provider
          ? { ...m, enabled: change.modelIds?.includes(m.id) ?? true }
          : m,
      ),
    ignore,
  );
  async function save(patch: Partial<UserSettings>) {
    const ref = granted(settings.ref, ...SETTINGS_OWNER);
    if (!ref) throw new Error("Settings are still loading");
    for (const [key, value] of Object.entries(patch))
      if (value !== undefined)
        await ref.set({ key, value } as SettingChange, BACKGROUND_CONTEXT);
  }
  return {
    providers: statuses,
    models,
    providersError: credentialError || providers.error,
    settings: values,
    settingsError: settings.error,
    /** The last failed change, rolled back. */
    saveError: settingsError,
    saving,
    /** Shows `patch` at once; set awaits its row, a failure rolls back and sets `saveError`. */
    /** The last failed enabled-models change, rolled back. */
    enabledError,
    /** Shows the change at once; a failure rolls back and sets `enabledError` for the provider. */
    setEnabledModels(change: EnabledChange) {
      setEnabledError(undefined);
      guessEnabled(change, async () => {
        try {
          const ref = providers.ref;
          if (!ref) throw new Error("Providers are still loading");
          await ref.setEnabledModels(change, BACKGROUND_CONTEXT);
        } catch (error) {
          setEnabledError({
            provider: change.provider,
            message: errorMessage(error),
          });
        }
      });
    },
    patchSettings(patch: Partial<UserSettings>) {
      setSettingsError("");
      guess(patch, () => save(patch));
    },
    reload: () => {
      providers.ref?.retry();
      settings.ref?.retry();
    },
  };
}
const Context = createContext<ReturnType<typeof useProviderData> | null>(null);
export function ProvidersProvider({ children }: { children: ReactNode }) {
  const value = useProviderData();
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useProviders() {
  const value = useContext(Context);
  if (!value) throw new Error("ProvidersProvider is missing");
  return value;
}
