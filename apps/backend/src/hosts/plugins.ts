// Adapted from pi/apps/p2/src/hosts/plugins.ts (MIT).
import { fileURLToPath } from "node:url";
import { createPlugins } from "@earendil-works/chord/plugins";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { SERVER_PACKAGES, WORKER_PACKAGES } from "./host-packages.ts";
export { SERVER_PACKAGES };
export const PLUGINS_DIRECTORY = fileURLToPath(
  new URL("../../plugins/", import.meta.url),
);
export function openPlugins(directory = PLUGINS_DIRECTORY) {
  return createPlugins(
    {
      roots: [{ path: directory, required: true }],
      base: [fileURLToPath(new URL("../", import.meta.url))],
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
