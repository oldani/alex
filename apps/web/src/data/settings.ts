import type { SettingChange } from "@plugins/settings/contract";
import { Settings, SETTINGS_OWNER } from "@plugins/settings/contract";
import { contract, createLive } from "@/lib/chord/primitives";
import { context, grantedOf, ready, type Chord } from "./chord";

export type SettingsData = ReturnType<typeof chordSettings>;

export function chordSettings(chord: Chord) {
  const held = contract(chord, Settings, () => ({}));
  const owner = grantedOf(held, ...SETTINGS_OWNER);
  return {
    values: createLive(() => held.ref()?.values),
    set: async (change: SettingChange) =>
      (await ready(owner)).set(change, context()),
  };
}
