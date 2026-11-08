import type { FastifyInstance } from "fastify";
import {
  bool,
  compile,
  obj,
  opt,
  type Static,
} from "@earendil-works/pi-schema";
import type { Equals, UserSettings } from "@alex/protocol";
import {
  defaultModelSetting,
  showThinkingSetting,
  defaultThinkingSetting,
  modelSelectionSchema,
  thinkingSchema,
} from "../settings/settings.js";
import { HttpError } from "../http/errors.js";
const patchSchema = obj({
  showThinking: opt(bool()),
  defaultModel: opt(modelSelectionSchema),
  defaultThinking: opt(thinkingSchema),
});
true satisfies Equals<Static<typeof patchSchema>, Partial<UserSettings>>;
const patch = compile(patchSchema);
export function settingsRoutes(app: FastifyInstance) {
  const current = (): UserSettings => ({
    showThinking: app.settings.get(showThinkingSetting),
    defaultModel: app.settings.get(defaultModelSetting),
    defaultThinking: app.settings.get(defaultThinkingSetting),
  });
  app.get("/api/settings", async () => current());
  app.patch("/api/settings", async (request) => {
    if (!patch.check(request.body))
      throw new HttpError(400, "bad_request", "Invalid settings");
    const { defaultModel, defaultThinking, showThinking } = request.body;
    if (
      defaultModel &&
      !app.providers.models.getModel(
        defaultModel.provider,
        defaultModel.modelId,
      )
    )
      throw new HttpError(
        400,
        "bad_request",
        "Choose a model from the catalog",
      );
    // defaultThinking is not tied to one model: readers clamp it to the
    // selected model's supported levels, as pi-ai does.
    if (defaultModel !== undefined)
      await app.settings.set(defaultModelSetting, defaultModel);
    if (defaultThinking !== undefined)
      await app.settings.set(defaultThinkingSetting, defaultThinking);
    if (showThinking !== undefined)
      await app.settings.set(showThinkingSetting, showThinking);
    return current();
  });
}
