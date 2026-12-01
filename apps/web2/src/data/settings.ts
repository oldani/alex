import type { SettingChange } from "@plugins/settings/contract";
import { Settings } from "@plugins/settings/contract";
import { contract, createLive } from "@/lib/chord/primitives";
import { context, owner, ready, type Chord } from "./chord";

export type SettingsData = ReturnType<typeof chordSettings>;

export function chordSettings(chord: Chord) {
  const held = contract(chord, Settings, () => ({}));
  return {
    values: createLive(() => held.ref()?.values),
    set: async (change: SettingChange) =>
      owner(await ready(held.ref)).set(change, context()),
  };
}
