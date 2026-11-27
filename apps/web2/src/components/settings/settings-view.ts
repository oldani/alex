import { createContext } from "solid-js";
import type { ViewStackController } from "@/components/ui/view-stack";

/** A page stacked over a section: a provider, a sign-in, a device, adding a device. */
export type SettingsView =
  | { kind: "provider"; id: string }
  | { kind: "sign-in"; provider: string; login: string }
  | { kind: "device"; id: string }
  | { kind: "add-device" };

export const SettingsStackContext =
  createContext<ViewStackController<SettingsView>>();
