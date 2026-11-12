import { appendFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { createModels } from "@earendil-works/pi-ai/models";
import { fauxProvider } from "@earendil-works/pi-ai/providers/faux";
import { FileCredentials } from "../../src/app/v1/node/credentials.ts";
const [path, countPath] = process.argv.slice(2);
if (!path || !countPath) throw new Error("Missing paths");
const credentials = new FileCredentials(path);
const models = createModels({ credentials });
const faux = fauxProvider();
models.setProvider({
  ...faux.provider,
  auth: {
    oauth: {
      name: "Fixture OAuth",
      login: async () => {
        throw new Error("Not signing in");
      },
      refresh: async (credential) => {
        await appendFile(countPath, "refresh\n");
        await delay(100);
        return {
          ...credential,
          access: "fresh",
          expires: Date.now() + 3600000,
        };
      },
      toAuth: async (credential) => ({ apiKey: credential.access }),
    },
  },
});
if ((await models.getAuth("faux"))?.auth.apiKey !== "fresh")
  throw new Error("Refresh failed");
await credentials.close();
