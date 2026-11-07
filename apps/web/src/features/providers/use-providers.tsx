import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { ModelInfo, ProviderStatus, UserSettings } from "@alex/protocol";
import { api, errorMessage } from "@/lib/api";
import { socketClient } from "@/lib/socket";
import { settingsValidator, snapshotValidator } from "./schemas";

type ProviderData = {
  /** Providers and models arrive together from the `providers` topic. */
  providers: ProviderStatus[] | undefined;
  models: ModelInfo[] | undefined;
  providersError: string;
  settings: UserSettings | undefined;
  settingsError: string;
  reload: () => void;
  patchSettings: (patch: Partial<UserSettings>) => Promise<void>;
};
const Context = createContext<ProviderData | null>(null);
export function ProvidersProvider({ children }: { children: ReactNode }) {
  const [snapshot, setSnapshot] = useState<{
    providers: ProviderStatus[];
    models: ModelInfo[];
  }>();
  const [settings, setSettings] = useState<UserSettings>();
  const [providersError, setProvidersError] = useState("");
  const [settingsError, setSettingsError] = useState("");
  const [revision, setRevision] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: explicit retry recreates the subscription and fetch.
  useEffect(() => {
    let active = true;
    setProvidersError("");
    setSettingsError("");
    api<unknown>("GET", "/api/settings").then(
      (value) => {
        if (!active) return;
        if (settingsValidator.check(value)) setSettings(value);
        else setSettingsError("Unexpected response from Alex");
      },
      (error) => {
        if (active) setSettingsError(errorMessage(error));
      },
    );
    const stop = socketClient.subscribe(
      { kind: "providers" },
      {
        message: (update) => {
          if (update.t === "value") {
            if (!snapshotValidator.check(update.value))
              throw new Error("Invalid provider snapshot");
            setSnapshot(update.value);
            setProvidersError("");
          } else if (update.t === "error")
            setProvidersError(update.error.message);
        },
      },
    );
    return () => {
      active = false;
      stop();
    };
  }, [revision]);
  const reload = useCallback(() => setRevision((n) => n + 1), []);
  const patchSettings = useCallback(async (patch: Partial<UserSettings>) => {
    const next = await api<unknown>("PATCH", "/api/settings", patch);
    if (!settingsValidator.check(next))
      throw new Error("Unexpected response from Alex");
    setSettings(next);
  }, []);
  const value = useMemo(
    () => ({
      providers: snapshot?.providers,
      models: snapshot?.models,
      providersError,
      settings,
      settingsError,
      reload,
      patchSettings,
    }),
    [snapshot, providersError, settings, settingsError, reload, patchSettings],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
export function useProviders() {
  const value = useContext(Context);
  if (!value) throw new Error("ProvidersProvider is missing");
  return value;
}
