import { createContext } from "solid-js";
import type { ViewStackController } from "@/components/ui/view-stack";

/** A page stacked over a section: a provider, a sign-in, a device, adding a device, an MCP server, its form, an import. */
export type SettingsView =
  | { kind: "provider"; id: string }
  | { kind: "sign-in"; provider: string; login: string }
  | { kind: "device"; id: string }
  | { kind: "add-device" }
  | { kind: "mcp-server"; name: string }
  | { kind: "mcp-form"; name: string | null }
  | { kind: "mcp-import" };

export const SettingsStackContext =
  createContext<ViewStackController<SettingsView>>();
