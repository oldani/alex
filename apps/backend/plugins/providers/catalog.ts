// Adapted from pi/packages/coding-agent/src/core/remote-catalog-provider.ts (MIT)
import { chmod, readFile, rename, writeFile } from "node:fs/promises";
import {
  formatUserAgent,
  getModelType,
  isModelType,
  type AnyModel,
  type ModelsStore,
  type ModelsStoreEntry,
  type ModelType,
  type Provider,
} from "@earendil-works/pi-ai";

const CATALOG_BASE_URL = "https://pi.dev";
const ATTEMPT_TIMEOUT_MS = 10_000;
/** A fetched catalog stays fresh this long; an unforced refresh inside the window sends no request. */
export const CATALOG_FRESH_MS = 4 * 60 * 60 * 1000;
const MODEL_TYPES: readonly ModelType[] = ["chat", "image", "classifier"];

export type CatalogOptions = {
  /** The data time of pi-ai's bundled models: an older remote catalog is ignored. */
  generatedAt?: number | undefined;
  baseUrl?: string;
  fetch?: typeof fetch;
};

const key = (model: AnyModel) => `${getModelType(model)}\0${model.id}`;
function merge(baseline: readonly AnyModel[], dynamic: readonly AnyModel[]) {
  const merged = new Map<string, AnyModel>();
  for (const model of [...baseline, ...dynamic]) merged.set(key(model), model);
  return [...merged.values()];
}

function parse(providerId: string, value: unknown): AnyModel[] {
  const entries = Array.isArray(value)
    ? value
    : value && typeof value === "object" && "models" in value
      ? value.models
      : undefined;
  if (!Array.isArray(entries))
    throw new Error(`Invalid model catalog for ${providerId}`);
  return entries
    .filter(
      (entry): entry is Record<string, unknown> =>
        typeof entry === "object" && entry !== null && "id" in entry,
    )
    .filter(
      (entry) =>
        entry.type === undefined ||
        MODEL_TYPES.includes(entry.type as ModelType),
    )
    .map((entry) => ({ ...entry, provider: providerId }) as AnyModel);
}

/**
 * Adds pi.dev's catalog for a static built-in provider on top of its bundled models. pi.dev reads
 * pi-ai's version from the User-Agent and serves the newest catalog that version can run.
 */
export function withRemoteCatalog(
  provider: Provider,
  options: CatalogOptions = {},
): Provider {
  const { generatedAt, baseUrl = CATALOG_BASE_URL } = options;
  const request = options.fetch ?? fetch;
  let dynamic: readonly AnyModel[] = [];
  const newer = (entry: ModelsStoreEntry | undefined) =>
    entry &&
    (generatedAt === undefined || (entry.lastModified ?? 0) > generatedAt)
      ? entry.models.filter((m) => m.provider === provider.id)
      : [];
  // Inherit, not spread: a provider may keep members on its prototype.
  return Object.assign(Object.create(provider) as Provider, {
    getModels: () =>
      merge(
        provider.getModels(),
        dynamic.filter((m) => isModelType(m, "chat")),
      ) as ReturnType<Provider["getModels"]>,
    getAllModels: () =>
      merge(provider.getAllModels?.() ?? provider.getModels(), dynamic),
    // pi.dev serves the catalog: a stale sign-in must not block or fail it.
    refreshModelsAuth: "configured",
    refreshModels: async (context) => {
      const stored = context.stored;
      const restored = newer(stored);
      const live = await context.publish({
        update: () => {
          dynamic = restored;
        },
      });
      if (!live || !context.allowNetwork || context.signal.aborted) return;
      if (
        !context.force &&
        stored?.checkedAt !== undefined &&
        stored.lastModified !== undefined &&
        Date.now() - stored.checkedAt < CATALOG_FRESH_MS
      )
        return;
      const url = new URL(
        `/api/models/providers/${encodeURIComponent(provider.id)}`,
        baseUrl,
      );
      url.searchParams.set("types", MODEL_TYPES.join(","));
      // Revalidate only when a cached body backs the validator, so a 304 never empties the overlay.
      const validator = stored?.models.length ? stored.etag : undefined;
      const response = await request(url, {
        headers: {
          accept: "application/json",
          "user-agent": formatUserAgent(),
          ...(validator ? { "if-none-match": validator } : {}),
        },
        signal: AbortSignal.any([
          context.signal,
          AbortSignal.timeout(ATTEMPT_TIMEOUT_MS),
        ]),
      });
      if (context.signal.aborted) return;
      const checkedAt = Date.now();
      if (response.status === 304 && stored) {
        await context.publish({ persist: { ...stored, checkedAt } });
        return;
      }
      if (response.status === 404 || response.status === 501) {
        await context.publish({
          persist: { models: [], checkedAt, lastModified: 0 },
          update: () => {
            dynamic = [];
          },
        });
        return;
      }
      if (!response.ok) {
        // Keep the cached body and its validator; the next refresh revalidates.
        await context.publish({
          persist: { ...(stored ?? { models: [] }), checkedAt },
        });
        throw new Error(
          `Model catalog request failed for ${provider.id}: ${response.status}`,
        );
      }
      const modified = Date.parse(response.headers.get("last-modified") ?? "");
      const etag = response.headers.get("etag");
      const entry: ModelsStoreEntry = {
        models: parse(provider.id, await response.json()),
        lastModified: Number.isNaN(modified) ? 0 : modified,
        ...(etag ? { etag } : {}),
        checkedAt,
      };
      if (context.signal.aborted) return;
      const models = newer(entry);
      await context.publish({
        persist: entry,
        update: () => {
          dynamic = models;
        },
      });
    },
  } satisfies Partial<Provider>);
}

/** `model-catalog.json` version 1: fetched catalogs by provider ID. */
type CatalogFile = {
  version: 1;
  providers: Record<string, ModelsStoreEntry>;
};
const FILE_VERSION = 1;

/**
 * Fetched catalogs in one JSON file. It is a cache: a missing, unreadable, or newer-version file
 * reads as empty, and the next fetch rewrites it. Only the server writes; workers read.
 */
export function fileModelsStore(path: string): ModelsStore {
  let writes = Promise.resolve();
  async function load(): Promise<CatalogFile> {
    try {
      const value = JSON.parse(await readFile(path, "utf8")) as CatalogFile;
      if (value?.version === FILE_VERSION && value.providers) return value;
    } catch {}
    return { version: FILE_VERSION, providers: {} };
  }
  function change(apply: (file: CatalogFile) => void) {
    const next = writes.then(async () => {
      const file = await load();
      apply(file);
      const temporary = `${path}.${process.pid}.tmp`;
      await writeFile(temporary, `${JSON.stringify(file)}\n`, { mode: 0o600 });
      await chmod(temporary, 0o600);
      await rename(temporary, path);
    });
    writes = next.catch(() => {});
    return next;
  }
  return {
    read: async (id) => (await load()).providers[id],
    write: (id, entry) =>
      change((file) => {
        file.providers[id] = entry;
      }),
    delete: (id) =>
      change((file) => {
        delete file.providers[id];
      }),
  };
}
