// Adapted from pi/apps/p2/src/hosts/plugins.ts (MIT).
import { fileURLToPath } from "node:url";
import { createPlugins } from "@earendil-works/chord/plugins";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { SERVER_PACKAGES, WORKER_PACKAGES } from "./host-packages.ts";
export { SERVER_PACKAGES };
export const PLUGINS_DIRECTORY = fileURLToPath(
  new URL("../../plugins/", import.meta.url),
);
/** The server's base code: a change restarts the server. */
const BASE = [
  "../",
  "../../package.json",
  "../../../../package.json",
  "../../../../package-lock.json",
].map((path) => fileURLToPath(new URL(path, import.meta.url)));
export function openPlugins(
  directory = PLUGINS_DIRECTORY,
  options: { base?: readonly string[] } = {},
) {
  return createPlugins(
    {
      roots: [{ path: directory, required: true }],
      base: options.base ?? BASE,
      api: { name: "@alex/app", versions: ["v1"] },
      kinds: {
        server: {
          platform: "node",
          hostPackages: Object.keys(SERVER_PACKAGES),
        },
        worker: {
          platform: "node",
          hostPackages: Object.keys(WORKER_PACKAGES),
        },
      },
      onError: (error) => console.error("plugins", error),
    },
    BACKGROUND_CONTEXT,
  );
}
