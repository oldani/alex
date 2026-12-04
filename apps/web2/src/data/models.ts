import { Login, Providers } from "@plugins/providers/contract";
import { contract, createLive } from "@/lib/chord/primitives";
import { context, ready, type Chord } from "./chord";

export type ProvidersData = ReturnType<typeof chordProviders>;
export type LoginData = ReturnType<ProvidersData["useLogin"]>;

export function chordProviders(chord: Chord) {
  const held = contract(chord, Providers, () => ({}));
  const ref = () => ready(held.ref);
  return {
    models: createLive(() => held.ref()?.models),
    statuses: createLive(() => held.ref()?.statuses),
    setApiKey: async (provider: string, key: string) =>
      (await ref()).setApiKey({ provider, key }, context()),
    logout: async (provider: string) =>
      (await ref()).logout({ provider }, context()),
    startLogin: async (provider: string) =>
      (await ref()).startLogin({ provider }, context()),
    /** `null` enables every model, including ones the provider adds later. */
    setEnabledModels: async (
      provider: string,
      modelIds: readonly string[] | null,
    ) =>
      (await ref()).setEnabledModels(
        { provider, modelIds: modelIds && [...modelIds] },
        context(),
      ),
    refreshModels: async () => (await ref()).refreshModels(context()),
    /** The connected account's usage windows. */
    usage: async (provider: string, signal?: AbortSignal) =>
      (await ref()).usage({ provider }, context(signal)),
    /** Sign-in `id`, followed while it's defined. Call it in a component. */
    useLogin(id: () => string | undefined) {
      const login = contract(chord, Login, () => {
        const value = id();
        return value ? { id: value } : undefined;
      });
      return {
        value: createLive(() => login.ref()?.value),
        answer: async (step: string, value: string) =>
          (await ready(login.ref)).answer({ step, value }, context()),
        cancel: async () => (await ready(login.ref)).cancel(context()),
      };
    },
  };
}
