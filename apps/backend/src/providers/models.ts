import {
  createModels,
  getSupportedThinkingLevels,
  ModelsError,
  type Models,
  type Provider,
} from "@earendil-works/pi-ai/models";
import type { Model, Api } from "@earendil-works/pi-ai";
import type { ModelInfo, ProviderStatus } from "@alex/protocol";
import { EventEmitter } from "node:events";
import { HttpError } from "../http/errors.js";
import type { SqliteCredentialStore } from "./credential-store.js";
import { PROVIDERS } from "./registry.js";

export function modelInfo(model: Model<Api>): ModelInfo {
  return {
    provider: model.provider,
    id: model.id,
    name: model.name,
    contextWindow: model.contextWindow,
    maxTokens: model.maxTokens,
    reasoning: model.reasoning,
    thinkingLevels: getSupportedThinkingLevels(model),
    input: model.input.filter(
      (i): i is "text" | "image" => i === "text" || i === "image",
    ),
    cost: {
      input: model.cost.input,
      output: model.cost.output,
      cacheRead: model.cost.cacheRead,
      cacheWrite: model.cost.cacheWrite,
    },
  };
}
export function createProviderModels(
  credentials: SqliteCredentialStore,
  providers: readonly Provider[] = PROVIDERS,
) {
  const models = createModels({
    credentials,
    identity: {
      attribution: { name: "alex", url: "http://localhost:3000" },
    },
  });
  for (const provider of providers) models.setProvider(provider);
  return models;
}
export function createProviderService(
  models: Models,
  credentials: SqliteCredentialStore,
) {
  const events = new EventEmitter();
  let cached: { until: number; value: ModelInfo[] } | undefined;
  let generation = 0;
  const failures = new Map<string, ProviderStatus["error"]>();
  function provider(id: string) {
    const value = models.getProvider(id);
    if (!value)
      throw new HttpError(404, "provider_not_found", "Provider not found");
    return value;
  }
  async function status(id: string): Promise<ProviderStatus> {
    const p = provider(id);
    const methods: ProviderStatus["methods"] = [];
    if (p.auth.apiKey)
      methods.push({ type: "api_key", name: p.auth.apiKey.name });
    if (p.auth.oauth)
      methods.push({
        type: "oauth",
        name: p.auth.oauth.name,
        ...(p.auth.oauth.isSubscription !== undefined
          ? { subscription: p.auth.oauth.isSubscription }
          : {}),
        ...(p.auth.oauth.loginLabel
          ? { loginLabel: p.auth.oauth.loginLabel }
          : {}),
      });
    const stored = (await credentials.list()).find(
      (row) => row.providerId === id,
    )?.type;
    try {
      const active = await models.checkAuth(id);
      const failure = failures.get(id);
      return {
        id,
        name: p.name,
        methods,
        configured: !!active,
        ...(active
          ? {
              active: {
                type: active.type,
                source: active.source ?? "stored credential",
              },
            }
          : {}),
        ...(stored ? { stored } : {}),
        ...(failure ? { error: failure } : {}),
      };
    } catch (error) {
      return {
        id,
        name: p.name,
        methods,
        configured: false,
        ...(stored ? { stored } : {}),
        error: {
          code:
            error instanceof ModelsError && error.code === "oauth"
              ? "oauth"
              : "auth",
          message: "Unable to authenticate. Reconnect this provider.",
        },
      };
    }
  }
  function changed(id: string) {
    generation++;
    cached = undefined;
    failures.delete(id);
    events.emit("changed");
  }
  function failed(id: string) {
    generation++;
    cached = undefined;
    failures.set(id, {
      code: "oauth",
      message: "Session refresh failed. Sign in again.",
    });
    events.emit("changed");
  }
  credentials.on("credentials-changed", changed);
  credentials.on("credentials-error", failed);
  return {
    models,
    credentials,
    provider,
    status,
    statuses: () => Promise.all(models.getProviders().map((p) => status(p.id))),
    async available() {
      const current = generation;
      if (cached && cached.until > Date.now()) return cached.value;
      const value = (await models.getAvailable())
        .map(modelInfo)
        .sort(
          (a, b) =>
            a.provider.localeCompare(b.provider) ||
            a.name.localeCompare(b.name),
        );
      if (generation === current)
        cached = { until: Date.now() + 30_000, value };
      return value;
    },
    subscribe(listener: () => void) {
      events.on("changed", listener);
      return () => {
        events.off("changed", listener);
      };
    },
    close() {
      credentials.off("credentials-changed", changed);
      credentials.off("credentials-error", failed);
      events.removeAllListeners();
    },
  };
}
export type ProviderService = ReturnType<typeof createProviderService>;
