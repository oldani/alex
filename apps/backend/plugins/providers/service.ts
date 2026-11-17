import { watch } from "node:fs";
import { dirname, basename } from "node:path";
import {
  createModels,
  getSupportedThinkingLevels,
  ModelsError,
  type Provider,
} from "@earendil-works/pi-ai/models";
import type { Api, Credential, Model } from "@earendil-works/pi-ai";
import type {
  CatalogModel,
  ProviderStatus,
  ProvidersSnapshot,
} from "./contract.ts";
import { PluginError, invalid } from "@alex/app/v1";
import { FileCredentials } from "@alex/app/v1/node";
import { getBuiltinModelDataGeneratedAt } from "@earendil-works/pi-ai/providers/all";
import { PROVIDERS } from "./registry.js";
import { fileModelsStore, withRemoteCatalog } from "./catalog.ts";

/** How often the server checks for a stale catalog; `CATALOG_FRESH_MS` decides whether it fetches. */
const CATALOG_CHECK_MS = 60 * 60 * 1000;

/** The built-in providers, each static one with pi.dev's catalog on top of its bundled models. */
export function remoteCatalogProviders(baseUrl?: string): Provider[] {
  const generatedAt = getBuiltinModelDataGeneratedAt();
  return PROVIDERS.map((p) =>
    p.refreshModels
      ? p
      : withRemoteCatalog(p, { generatedAt, ...(baseUrl ? { baseUrl } : {}) }),
  );
}

export function modelInfo(
  model: Model<Api>,
  providerName: string,
): CatalogModel {
  return {
    provider: model.provider,
    providerName,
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

/**
 * Owns credentials, the shared `Models`, provider status, and change notifications. Model catalogs
 * are cached in `catalogPath`. With `catalogUrl` (the server), the service fetches them: at
 * start, hourly once stale, and when a provider connects. Without it (workers, or fetching turned
 * off), it reloads the cache when the file changes.
 */
export function createProviderService(options: {
  path: string;
  catalogPath: string;
  providers?: readonly Provider[];
  catalogUrl?: string | null;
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
  const fetchCatalogs = !!options.catalogUrl;
  const lifetime = new AbortController();
  let connected: Set<string> | undefined;
  const watcher = watch(dirname(options.path), (_event, name) => {
    if (name === basename(options.path)) void refresh().catch(() => {});
    else if (!fetchCatalogs && name === basename(options.catalogPath))
      void restore()
        .then(refresh)
        .catch(() => {});
  });
  watcher.unref();
  const timer = fetchCatalogs
    ? setInterval(() => void updateCatalogs().catch(() => {}), CATALOG_CHECK_MS)
    : undefined;
  timer?.unref();
  const models = createModels({
    credentials,
    modelsStore: fileModelsStore(options.catalogPath),
    // Saved credentials are the only source: no environment variables or credential files.
    authContext: {
      env: async () => undefined,
      fileExists: async () => false,
    },
    identity: { attribution: { name: "alex", url: "http://localhost:3000" } },
  });
  for (const p of options.providers ??
    remoteCatalogProviders(options.catalogUrl ?? undefined))
    models.setProvider(p);

  /** Loads the cached catalogs, without network. */
  async function restore() {
    await models.refresh({ allowNetwork: false, signal: lifetime.signal });
  }
  /**
   * Fetches the catalogs of connected providers (`providers`, or all) and answers the IDs that
   * failed. Unforced, a catalog fetched within `CATALOG_FRESH_MS` sends no request.
   */
  async function updateCatalogs(
    selection: { providers?: readonly string[]; force?: boolean } = {},
  ) {
    const result = await models.refresh({
      ...selection,
      allowNetwork: true,
      signal: lifetime.signal,
    });
    await refresh();
    return [...result.errors.keys()];
  }
  /** On the server, a provider that connects gets its catalog fetched at once. */
  function fetchNewlyConnected(value: ProvidersSnapshot) {
    if (!fetchCatalogs) return;
    const now = new Set(
      value.providers.filter((p) => p.stored).map((p) => p.id),
    );
    const added = connected ? [...now].filter((id) => !connected?.has(id)) : [];
    connected = now;
    if (added.length)
      void updateCatalogs({ providers: added, force: true }).catch(() => {});
  }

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
      await models.checkAuth(p.id);
      const failure = stored === "oauth" ? failures.get(p.id) : undefined;
      return { ...base, ...(failure ? { error: failure } : {}) };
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
  /** Connected models, grouped by provider in registry order, then by name. */
  async function available() {
    const providers = models.getProviders();
    const order = new Map(providers.map((p, index) => [p.id, index]));
    const names = new Map(providers.map((p) => [p.id, p.name]));
    const rank = (model: CatalogModel) => order.get(model.provider) ?? 0;
    return (await models.getAvailable())
      .map((m) => modelInfo(m, names.get(m.provider) ?? m.provider))
      .sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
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
        fetchNewlyConnected(snapshot);
        return snapshot;
      });
    latest = next;
    return next;
  }

  return {
    models,
    credentials,
    refresh,
    updateCatalogs,
    /** Loads the cached catalogs and the first snapshot; the server then fetches stale catalogs. */
    async start() {
      await restore();
      await refresh();
      if (fetchCatalogs) void updateCatalogs().catch(() => {});
    },
    get snapshot() {
      return snapshot;
    },
    get error() {
      return fileError;
    },
    async close() {
      watcher.close();
      clearInterval(timer);
      lifetime.abort();
      await latest?.catch(() => {});
      await credentials.close();
    },
    provider,
    status,
    statuses,
    available,
    /** Stores the key unchecked; a bad key fails the first request that uses it. */
    async saveApiKey(id: string, key: string) {
      if (!provider(id).auth.apiKey)
        throw invalid("args", "This provider does not support API keys");
      await credentials.modify(id, async () => ({ type: "api_key", key }));
      failures.delete(id);
      await refresh();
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
