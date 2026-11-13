import assert from "node:assert/strict";
import test from "node:test";
import { PROVIDERS } from "../../plugins/providers/registry.ts";

test("Alex offers nine providers in display order, each with chat models", () => {
  assert.deepEqual(
    PROVIDERS.map((p) => p.id),
    [
      "openai-codex",
      "anthropic",
      "opencode",
      "opencode-go",
      "openrouter",
      "xai",
      "deepseek",
      "meta",
      "vercel-ai-gateway",
    ],
  );
  for (const provider of PROVIDERS)
    assert.ok(provider.getModels().length, provider.id);
});
