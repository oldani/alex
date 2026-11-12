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
import { Settings } from "../../../../backend/plugins/settings/contract";
import type { UserSettings } from "../../../../backend/plugins/settings/contract";
import { useContract } from "@/lib/chord";
function useProviderData() {
  const providers = useContract(Providers, {});
  const settings = useContract(Settings, {});
  const statuses = useWatch(providers.ref?.statuses);
  const models = useWatch(providers.ref?.models);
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
  async function save(patch: Partial<UserSettings>) {
    const ref = settings.ref;
    if (ref?.variant !== "owner") throw new Error("Settings are still loading");
    if (patch.showThinking !== undefined)
      await ref.set(
        { key: "showThinking", value: patch.showThinking },
        BACKGROUND_CONTEXT,
      );
    if (patch.defaultModel !== undefined)
      await ref.set(
        { key: "defaultModel", value: patch.defaultModel },
        BACKGROUND_CONTEXT,
      );
    if (patch.defaultThinking !== undefined)
      await ref.set(
        { key: "defaultThinking", value: patch.defaultThinking },
        BACKGROUND_CONTEXT,
      );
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
