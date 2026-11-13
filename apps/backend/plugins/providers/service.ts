import { watch } from "node:fs";
import { dirname, basename } from "node:path";
import {
  createModels,
  getSupportedThinkingLevels,
  ModelsError,
  type Provider,
} from "@earendil-works/pi-ai/models";
import type {
  Api,
  AuthContext,
  Credential,
  Model,
} from "@earendil-works/pi-ai";
import type {
  ModelInfo,
  ProviderStatus,
  ProvidersSnapshot,
} from "./contract.ts";
import { PluginError, invalid } from "@alex/app/v1";
import { FileCredentials } from "@alex/app/v1/node";
import { PROVIDERS } from "./registry.js";

const VALIDATION_TIMEOUT_MS = 15_000;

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

function methods(p: Provider): ProviderStatus["methods"] {
  const result: ProviderStatus["methods"] = [];
  if (p.auth.apiKey) result.push({ type: "api_key", name: p.auth.apiKey.name });
  const oauth = p.auth.oauth;
  if (oauth)
    result.push({
      type: "oauth",
      name: oauth.name,
      ...(oauth.isSubscription !== undefined
        ? { subscription: oauth.isSubscription }
        : {}),
      ...(oauth.loginLabel ? { loginLabel: oauth.loginLabel } : {}),
    });
  return result;
}

type Listener = (snapshot: ProvidersSnapshot) => void;

/** Owns credentials, the shared `Models`, provider status, and change notifications. */
export function createProviderService(options: {
  path: string;
  providers?: readonly Provider[];
  authContext?: AuthContext;
}) {
  const failures = new Map<string, NonNullable<ProviderStatus["error"]>>();
  const listeners = new Set<Listener>();
  // Serialized so an older snapshot never reaches listeners after a newer one.
  let latest: Promise<ProvidersSnapshot> | undefined;

  const credentials = new FileCredentials(options.path, (id) => {
    failures.set(id, {
      code: "oauth",
      message: "Session refresh failed. Sign in again.",
    });
    void refresh().catch(() => {});
  });
  let snapshot: ProvidersSnapshot = { providers: [], models: [] };
  let fileError = "";
  const watcher = watch(dirname(options.path), (_event, name) => {
    if (name === basename(options.path)) void refresh().catch(() => {});
  });
  watcher.unref();
  const models = createModels({
    credentials,
    ...(options.authContext ? { authContext: options.authContext } : {}),
    identity: { attribution: { name: "alex", url: "http://localhost:3000" } },
  });
  for (const p of options.providers ?? PROVIDERS) models.setProvider(p);

  function provider(id: string) {
    const value = models.getProvider(id);
    if (!value)
      throw new PluginError("provider_not_found", "Provider not found");
    return value;
  }
  async function describe(
    p: Provider,
    stored: Credential["type"] | undefined,
  ): Promise<ProviderStatus> {
    const base = {
      id: p.id,
      name: p.name,
      methods: methods(p),
      ...(stored ? { stored } : {}),
    };
    try {
      const active = await models.checkAuth(p.id);
      const failure = stored === "oauth" ? failures.get(p.id) : undefined;
      return {
        ...base,
        ...(active
          ? {
              active: {
                type: active.type,
                source: active.source ?? "stored credential",
              },
            }
          : {}),
        ...(failure ? { error: failure } : {}),
      };
    } catch (error) {
      return {
        ...base,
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
  async function statuses() {
    const stored = new Map(
      (await credentials.list()).map((row) => [row.providerId, row.type]),
    );
    return Promise.all(
      models.getProviders().map((p) => describe(p, stored.get(p.id))),
    );
  }
  async function status(id: string) {
    const p = provider(id);
    const stored = (await credentials.list()).find(
      (row) => row.providerId === id,
    )?.type;
    return describe(p, stored);
  }
  async function available() {
    const order = models.getProviders().map((p) => p.id);
    return (await models.getAvailable())
      .map(modelInfo)
      .sort(
        (a, b) =>
          order.indexOf(a.provider) - order.indexOf(b.provider) ||
          a.name.localeCompare(b.name),
      );
  }
  function refresh() {
    const previous = latest ?? Promise.resolve();
    const next = previous
      .catch(() => {})
      .then(async () => {
        try {
          await credentials.reload();
          fileError = "";
        } catch {
          fileError =
            "auth.json is invalid. Fix the file to reconnect providers.";
        }
        snapshot = { providers: await statuses(), models: await available() };
        for (const listener of listeners) listener(snapshot);
        return snapshot;
      });
    latest = next;
    return next;
  }

  return {
    models,
    credentials,
    refresh,
    get snapshot() {
      return snapshot;
    },
    get error() {
      return fileError;
    },
    async close() {
      watcher.close();
      await latest?.catch(() => {});
      await credentials.close();
    },
    provider,
    status,
    statuses,
    available,
    /**
     * Checks the key with a one-token request, then stores it. Any HTTP
     * answer other than 401/403 or 5xx means the provider accepted the key.
     */
    async saveApiKey(
      id: string,
      key: string,
    ): Promise<"saved" | "invalid" | "unreachable"> {
      const p = provider(id);
      if (!p.auth.apiKey)
        throw invalid("args", "This provider does not support API keys");
      const candidates = p.getModels();
      const model =
        candidates
          .filter((m) => m.cost.input > 0)
          .sort((a, b) => a.cost.input - b.cost.input)[0] ?? candidates[0];
      if (!model) return "unreachable";
      let httpStatus: number | undefined;
      try {
        const result = await models.completeSimple(
          model,
          {
            messages: [{ role: "user", content: "hi", timestamp: Date.now() }],
          },
          {
            apiKey: key,
            maxTokens: 1,
            maxRetries: 0,
            signal: AbortSignal.timeout(VALIDATION_TIMEOUT_MS),
            // SDK errors can surface before onResponse; read the status from the transport.
            fetch: async (input, init) => {
              const response = await fetch(input, init);
              httpStatus = response.status;
              return response;
            },
          },
        );
        if (result.stopReason !== "error" && result.stopReason !== "aborted")
          httpStatus ??= 200;
      } catch {
        // Classified by the HTTP status below; the error may echo the key.
      }
      if (httpStatus === 401 || httpStatus === 403) return "invalid";
      if (httpStatus === undefined || httpStatus >= 500) return "unreachable";
      await credentials.modify(id, async () => ({ type: "api_key", key }));
      failures.delete(id);
      await refresh();
      return "saved";
    },
    async logout(id: string) {
      provider(id);
      await models.logout(id);
      failures.delete(id);
      await refresh();
    },
    /** Delivers the current snapshot, then one after every credential change. */
    subscribe(listener: Listener) {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
}
export type ProviderService = ReturnType<typeof createProviderService>;
