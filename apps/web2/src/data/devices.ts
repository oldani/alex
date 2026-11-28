import type { Static } from "@alex/app/v1";
import { Device, Devices } from "@plugins/devices/contract";
import { contract, createLive } from "@/lib/chord/primitives";
import { context, ready, type Chord } from "./chord";

export type DeviceInfo = Static<typeof Device>;

export type DevicesData = {
  devices: () => readonly DeviceInfo[] | undefined;
  /** The caller's own device ID. */
  current: () => string | undefined;
  /** No public URL: links work only on this computer, so Add a device is hidden. */
  localOnly: () => boolean | undefined;
  addLink(origin: string): Promise<{ url: string; expires: number }>;
  rename(id: string, label: string): Promise<unknown>;
  signOut(id: string): Promise<unknown>;
  signOutAll(): Promise<unknown>;
};

export function chordDevices(chord: Chord): DevicesData {
  const held = contract(chord, Devices, () => ({}));
  const ref = () => ready(held.ref);
  return {
    devices: createLive(() => held.ref()?.devices),
    current: createLive(() => held.ref()?.current),
    localOnly: createLive(() => held.ref()?.localOnly),
    addLink: async (origin) => (await ref()).addLink({ origin }, context()),
    rename: async (id, label) => (await ref()).rename({ id, label }, context()),
    signOut: async (id) => (await ref()).signOut({ id }, context()),
    signOutAll: async () => (await ref()).signOutAll(context()),
  };
}
