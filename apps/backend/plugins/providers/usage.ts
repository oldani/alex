import {
  compile,
  num,
  obj,
  opt,
  str,
  unknown,
  type Static,
  type modelSchema,
} from "@alex/app/v1";
import type { OAuthCredential } from "@earendil-works/pi-ai";
import type { ModelUsage, UsageWindow } from "./contract.ts";
import type { ProviderService } from "./service.ts";

const FRESH_MS = 45_000;
const unavailable: ModelUsage = { status: "unavailable" };
const unsupported: ModelUsage = { status: "unsupported" };

function windowUsage(
  kind: UsageWindow["kind"],
  used: number,
  resetsAt: number,
): UsageWindow {
  return {
    kind,
    percentLeft: Math.max(0, 100 - used),
    ...(resetsAt > 0 && resetsAt <= 8.64e15 ? { resetsAt } : {}),
  };
}

const claudeUsage = compile(
  obj({ five_hour: opt(unknown()), seven_day: opt(unknown()) }, { open: true }),
);
const claudeWindow = compile(
  obj(
    { utilization: num({ min: 0 }), resets_at: opt(unknown()) },
    { open: true },
  ),
);

function readClaudeUsage(data: unknown): UsageWindow[] {
  if (!claudeUsage.check(data)) return [];
  const windows: UsageWindow[] = [];
  function add(kind: UsageWindow["kind"], value: unknown) {
    if (!claudeWindow.check(value)) return;
    windows.push(
      windowUsage(
        kind,
        value.utilization,
        typeof value.resets_at === "string" ? Date.parse(value.resets_at) : NaN,
      ),
    );
  }
  add("five_hour", data.five_hour);
  add("weekly", data.seven_day);
  return windows;
}

const codexUsage = compile(
  obj(
    {
      rate_limit: obj(
        { primary_window: opt(unknown()), secondary_window: opt(unknown()) },
        { open: true },
      ),
    },
    { open: true },
  ),
);
const codexWindow = compile(
  obj(
    {
      used_percent: num({ min: 0 }),
      limit_window_seconds: num(),
      reset_at: opt(unknown()),
    },
    { open: true },
  ),
);

function readCodexUsage(data: unknown): UsageWindow[] {
  if (!codexUsage.check(data)) return [];
  const windows = new Map<UsageWindow["kind"], UsageWindow>();
  for (const value of [
    data.rate_limit.primary_window,
    data.rate_limit.secondary_window,
  ]) {
    if (!codexWindow.check(value)) continue;
    const kind =
      value.limit_window_seconds === 5 * 3600
        ? "five_hour"
        : value.limit_window_seconds === 7 * 86400
          ? "weekly"
          : undefined;
    if (!kind || windows.has(kind)) continue;
    windows.set(
      kind,
      windowUsage(
        kind,
        value.used_percent,
        typeof value.reset_at === "number" ? value.reset_at * 1000 : NaN,
      ),
    );
  }
  return [...windows.values()];
}

type UsageSource = {
  url: string;
  headers(credential: OAuthCredential): Record<string, string>;
  parse(data: unknown): UsageWindow[];
};
const accountId = compile(str({ min: 1 }));
// Only integration code knows provider IDs and wire formats. Both sources report account-wide windows.
const sources = new Map<string, UsageSource>([
  [
    "anthropic",
    {
      url: "https://api.anthropic.com/api/oauth/usage",
      headers: () => ({ "anthropic-beta": "oauth-2025-04-20" }),
      parse: readClaudeUsage,
    },
  ],
  [
    "openai-codex",
    {
      url: "https://chatgpt.com/backend-api/wham/usage",
      headers: (credential) =>
        accountId.check(credential.accountId)
          ? { "chatgpt-account-id": credential.accountId }
          : {},
      parse: readCodexUsage,
    },
  ],
]);

/** Server-only, shared by all owner views. Quota requests never run on a conversation worker. */
export function createUsageReader({ models, credentials }: ProviderService) {
  const lifetime = new AbortController();
  const cache = new Map<
    string,
    {
      access: string;
      expiresAt: number;
      result: Promise<ModelUsage>;
    }
  >();
  async function fetchUsage(
    source: UsageSource,
    credential: OAuthCredential,
    signal: AbortSignal,
  ): Promise<ModelUsage> {
    const response = await fetch(source.url, {
      headers: {
        accept: "application/json",
        authorization: `Bearer ${credential.access}`,
        ...source.headers(credential),
      },
      redirect: "error",
      signal,
    });
    if (!response.ok) {
      await response.body?.cancel();
      return unavailable;
    }
    const windows = source.parse(await response.json());
    return windows.length ? { status: "available", windows } : unavailable;
  }
  return {
    async read({
      provider,
      modelId,
    }: Static<typeof modelSchema>): Promise<ModelUsage> {
      const source = sources.get(provider);
      if (!source || !models.getModel(provider, modelId)) return unsupported;
      const signal = AbortSignal.any([
        lifetime.signal,
        AbortSignal.timeout(8000),
      ]);
      try {
        const saved = await credentials.read(provider, { signal });
        if (saved?.type !== "oauth") {
          cache.delete(provider);
          return unsupported;
        }
        const auth = await models.getAuth(provider, { signal });
        const credential =
          auth?.auth.apiKey === saved.access
            ? saved
            : await credentials.read(provider, { signal });
        if (
          credential?.type !== "oauth" ||
          auth?.auth.apiKey !== credential.access
        )
          return unavailable;
        let entry = cache.get(provider);
        if (
          entry?.access !== credential.access ||
          entry.expiresAt <= Date.now()
        ) {
          entry = {
            access: credential.access,
            expiresAt: Date.now() + FRESH_MS,
            result: fetchUsage(source, credential, signal).catch(
              () => unavailable,
            ),
          };
          cache.set(provider, entry);
        }
        const usage = await entry.result;
        // Don't publish a previous account's quotas if the owner changed credentials during the request.
        const current = await credentials.read(provider, { signal });
        return current?.type === "oauth" && current.access === entry.access
          ? usage
          : unavailable;
      } catch {
        return unavailable;
      }
    },
    close() {
      lifetime.abort();
      cache.clear();
    },
  };
}
