import type {
  LoginState,
  ModelInfo,
  ProviderStatus,
} from "@plugins/providers/contract";
import { Login, Providers } from "@plugins/providers/contract";
import { contract, createLive } from "@/lib/chord/primitives";
import { context, ready, type Chord } from "./chord";

export type LoginData = {
  value: () => LoginState | undefined;
  answer(step: string, value: string): Promise<unknown>;
  cancel(): Promise<unknown>;
};

export type ProvidersData = {
  models: () => readonly ModelInfo[] | undefined;
  statuses: () => readonly ProviderStatus[] | undefined;
  setApiKey(provider: string, key: string): Promise<unknown>;
  logout(provider: string): Promise<unknown>;
  startLogin(provider: string): Promise<{ id: string }>;
  /** `null` enables every model, including ones the provider adds later. */
  setEnabledModels(
    provider: string,
    modelIds: readonly string[] | null,
  ): Promise<unknown>;
  refreshModels(): Promise<{ failed: string[] }>;
  /** Sign-in `id`, followed while it's defined. Call it in a component. */
  useLogin(id: () => string | undefined): LoginData;
};

export function chordProviders(chord: Chord): ProvidersData {
  const held = contract(chord, Providers, () => ({}));
  const ref = () => ready(held.ref);
  return {
    models: createLive(() => held.ref()?.models),
    statuses: createLive(() => held.ref()?.statuses),
    setApiKey: async (provider, key) =>
      (await ref()).setApiKey({ provider, key }, context()),
    logout: async (provider) => (await ref()).logout({ provider }, context()),
    startLogin: async (provider) =>
      (await ref()).startLogin({ provider }, context()),
    setEnabledModels: async (provider, modelIds) =>
      (await ref()).setEnabledModels(
        { provider, modelIds: modelIds && [...modelIds] },
        context(),
      ),
    refreshModels: async () => (await ref()).refreshModels(context()),
    useLogin(id) {
      const login = contract(chord, Login, () => {
        const value = id();
        return value ? { id: value } : undefined;
      });
      return {
        value: createLive(() => login.ref()?.value),
        answer: async (step, value) =>
          (await ready(login.ref)).answer({ step, value }, context()),
        cancel: async () => (await ready(login.ref)).cancel(context()),
      };
    },
  };
}
