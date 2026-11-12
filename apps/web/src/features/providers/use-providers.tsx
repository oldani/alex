import { createContext, useContext, type ReactNode } from "react";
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
  const values = useWatch(settings.ref?.values);
  async function patchSettings(patch: Partial<UserSettings>) {
    const ref = settings.ref;
    if (!ref || ref.variant !== "owner")
      throw new Error("Settings are still loading");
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
    reload: () => {
      providers.ref?.retry();
      settings.ref?.retry();
    },
    patchSettings,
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
