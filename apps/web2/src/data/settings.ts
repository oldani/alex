import type { SettingChange, SettingsValues } from "@plugins/settings/contract";
import { Settings } from "@plugins/settings/contract";
import { contract, createLive } from "@/lib/chord/primitives";
import { context, owner, ready, type Chord } from "./chord";

export type SettingsData = {
  values: () => SettingsValues | undefined;
  set(change: SettingChange): Promise<unknown>;
};

export function chordSettings(chord: Chord): SettingsData {
  const held = contract(chord, Settings, () => ({}));
  return {
    values: createLive(() => held.ref()?.values),
    set: async (change) => owner(await ready(held.ref)).set(change, context()),
  };
}
