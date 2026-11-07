import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import type { ModelInfo, ProviderStatus, UserSettings } from "@alex/protocol";
import { api } from "@/lib/api";
import { socketClient } from "@/lib/socket";
import {
  modelsValidator,
  providersValidator,
  settingsValidator,
} from "./schemas";

type ProviderData = {
  providers: ProviderStatus[] | undefined;
  models: ModelInfo[] | undefined;
  settings: UserSettings | undefined;
  error: string;
  reload: () => void;
  patchSettings: (patch: Partial<UserSettings>) => Promise<void>;
};
const Context = createContext<ProviderData | null>(null);
export const message = (error: unknown) =>
  error instanceof Error
    ? error.message
    : "Unable to load providers. Try again.";
export function ProvidersProvider({ children }: { children: ReactNode }) {
  const [providers, setProviders] = useState<ProviderStatus[]>();
  const [models, setModels] = useState<ModelInfo[]>();
  const [settings, setSettings] = useState<UserSettings>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: explicit retry recreates the subscription and initial fetch.
  useEffect(() => {
    let active = true;
    let generation = 0;
    async function refresh() {
      const current = ++generation;
      try {
        const [m, s] = await Promise.all([
          api<unknown>("GET", "/api/models"),
          api<unknown>("GET", "/api/settings"),
        ]);
        if (!modelsValidator.check(m) || !settingsValidator.check(s))
          throw new Error("Unexpected response from Alex");
        if (active && current === generation) {
          setModels(m);
          setSettings(s);
          setError("");
        }
      } catch (error) {
        if (active && current === generation) setError(message(error));
      }
    }
    void refresh();
    const stop = socketClient.subscribe(
      { kind: "providers" },
      {
        message: (update) => {
          if (update.t === "value") {
            if (!providersValidator.check(update.value))
              throw new Error("Invalid provider status");
            setProviders(update.value);
            void refresh();
          } else if (update.t === "error") setError(update.error.message);
        },
      },
    );
    return () => {
      active = false;
      stop();
    };
  }, [revision]);
  async function patchSettings(patch: Partial<UserSettings>) {
    const next = await api<unknown>("PATCH", "/api/settings", patch);
    if (!settingsValidator.check(next))
      throw new Error("Unexpected response from Alex");
    setSettings(next);
  }
  return (
    <Context.Provider
      value={{
        providers,
        models,
        settings,
        error,
        reload: () => setRevision((n) => n + 1),
        patchSettings,
      }}
    >
      {children}
    </Context.Provider>
  );
}
export function useProviders() {
  const value = useContext(Context);
  if (!value) throw new Error("ProvidersProvider is missing");
  return value;
}
export function useModels() {
  const { models, error, reload } = useProviders();
  return { models, error, reload };
}
export function useSettings() {
  const { settings, patchSettings } = useProviders();
  return { settings, patchSettings };
}
