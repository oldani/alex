import type { Static } from "@alex/app/v1";
import { Device, Devices } from "@plugins/devices/contract";
import { contract, createLive } from "@/lib/chord/primitives";
import { context, ready, type Chord } from "./chord";

export type DeviceInfo = Static<typeof Device>;

export type DevicesData = ReturnType<typeof chordDevices>;

export function chordDevices(chord: Chord) {
  const held = contract(chord, Devices, () => ({}));
  const ref = () => ready(held.ref);
  return {
    devices: createLive(() => held.ref()?.devices),
    /** The caller's own device ID. */
    current: createLive(() => held.ref()?.current),
    /** No public URL: links work only on this computer, so Add a device is hidden. */
    localOnly: createLive(() => held.ref()?.localOnly),
    addLink: async (origin: string) =>
      (await ref()).addLink({ origin }, context()),
    rename: async (id: string, label: string) =>
      (await ref()).rename({ id, label }, context()),
    signOut: async (id: string) => (await ref()).signOut({ id }, context()),
    signOutAll: async () => (await ref()).signOutAll(context()),
  };
}
