import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { until } from "@alex/app/v1";
import { withAbortSignal } from "@earendil-works/chord/context";
import { createProvider } from "@earendil-works/pi-ai/models";
import { fauxProvider } from "@earendil-works/pi-ai/providers/faux";
import { Providers } from "#plugins/providers/contract.ts";
import { SERVER_PACKAGES } from "#src/hosts/host-packages.ts";
import { clientOf, ctx, pluginFixture } from "#support/chord.ts";

test("the selected model reads its connected account's reported usage windows", async (t) => {
  const { provider: faux } = fauxProvider();
  const modules = {
    ...SERVER_PACKAGES,
    "@earendil-works/pi-ai/providers/all": {
      ...SERVER_PACKAGES["@earendil-works/pi-ai/providers/all"],
      builtinProviders: () =>
        ["anthropic", "openai-codex"].map((id) =>
          createProvider({
            id,
            models: faux
              .getModels()
              .map((model) => ({ ...model, provider: id })),
            api: { stream: faux.stream, streamSimple: faux.streamSimple },
            auth: {
              oauth: {
                name: "Subscription",
                login: async () => assert.fail("Already signed in"),
                refresh: async () => assert.fail("Token is still valid"),
                toAuth: async ({ access }) => ({ apiKey: access }),
              },
            },
          }),
        ),
    },
  };
  const f = await pluginFixture("providers", { modules });
  t.after(() => f.cleanup());
  const expires = Date.now() + 3600_000;
  await writeFile(
    join(f.home, "auth.json"),
    JSON.stringify({
      anthropic: {
        type: "oauth",
        access: "claude-access",
        refresh: "secret",
        expires,
      },
      "openai-codex": {
        type: "oauth",
        access: "codex-access",
        refresh: "secret",
        expires,
        accountId: "test-account",
      },
    }),
  );
  const reset = "2026-12-08T16:00:00Z";
  const requests: string[][] = [];
  t.mock.method(
    globalThis,
    "fetch",
    async (url: string, options: RequestInit) => {
      const headers = new Headers(options.headers);
      if (url === "https://api.anthropic.com/api/oauth/usage") {
        requests.push([
          url,
          headers.get("authorization") ?? "",
          headers.get("anthropic-beta") ?? "",
        ]);
        return Response.json({
          five_hour: { utilization: 82, resets_at: reset },
          seven_day: { utilization: 37.5, resets_at: null },
          unrelated: { utilization: 100 },
        });
      }
      if (url === "https://chatgpt.com/backend-api/wham/usage") {
        requests.push([
          url,
          headers.get("authorization") ?? "",
          headers.get("chatgpt-account-id") ?? "",
        ]);
        return Response.json({
          rate_limit: {
            // A weekly-only plan can put its weekly limit in the primary window.
            primary_window: {
              used_percent: 64,
              limit_window_seconds: 604_800,
              reset_at: Date.parse(reset) / 1000,
            },
            secondary_window: null,
          },
        });
      }
      throw new Error("Unexpected network request");
    },
  );
  const a = await clientOf(f.host);
  t.after(() => a.client.close(ctx));
  const providers = await a.client.get(Providers, {}, ctx);
  const models = await until(
    providers.models,
    (models) => new Set(models.map((model) => model.provider)).size === 2,
    withAbortSignal(AbortSignal.timeout(4000), ctx),
  );
  const selected = (provider: string) => {
    const model = models.find((m) => m.provider === provider);
    assert.ok(model);
    return { provider, modelId: model.id };
  };

  const claude = selected("anthropic");
  const codex = selected("openai-codex");
  const [first, sameAccount] = await Promise.all([
    providers.usage(claude, ctx),
    providers.usage(claude, ctx),
  ]);
  assert.deepEqual(first, {
    status: "available",
    windows: [
      { kind: "five_hour", percentLeft: 18, resetsAt: Date.parse(reset) },
      { kind: "weekly", percentLeft: 62.5 },
    ],
  });
  assert.deepEqual(sameAccount, first);
  assert.deepEqual(await providers.usage(codex, ctx), {
    status: "available",
    windows: [{ kind: "weekly", percentLeft: 36, resetsAt: Date.parse(reset) }],
  });
  await providers.logout({ provider: claude.provider }, ctx);
  assert.deepEqual(await providers.usage(claude, ctx), {
    status: "unsupported",
  });
  assert.deepEqual(requests, [
    [
      "https://api.anthropic.com/api/oauth/usage",
      "Bearer claude-access",
      "oauth-2025-04-20",
    ],
    [
      "https://chatgpt.com/backend-api/wham/usage",
      "Bearer codex-access",
      "test-account",
    ],
  ]);
});
