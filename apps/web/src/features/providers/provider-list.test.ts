import { expect, it } from "vitest";
import type { ProviderStatus } from "@plugins/providers/contract";
import { providerEnvHint, providerList } from "./provider-list";

it("keeps registry order in connected and available, including stored and broken credentials", () => {
  const providers: ProviderStatus[] = [
    { id: "codex", name: "Codex", methods: [] },
    {
      id: "anthropic",
      name: "Anthropic",
      methods: [],
      active: { type: "api_key", source: "env" },
    },
    { id: "opencode", name: "Zen", methods: [], stored: "api_key" },
    { id: "opencode-go", name: "Go", methods: [] },
    {
      id: "xai",
      name: "xAI",
      methods: [],
      error: { code: "auth", message: "Reconnect" },
    },
  ];
  const groups = providerList(providers);
  expect(groups.connected.map((p) => p.id)).toEqual([
    "anthropic",
    "opencode",
    "xai",
  ]);
  expect(groups.available.map((p) => p.id)).toEqual(["codex", "opencode-go"]);
  expect(providerList([])).toEqual({ connected: [], available: [] });
});

it("hints the shared OpenCode variable and leaves OAuth-only providers without one", () => {
  expect(providerEnvHint("opencode")).toBe("OPENCODE_API_KEY");
  expect(providerEnvHint("opencode-go")).toBe("OPENCODE_API_KEY");
  expect(providerEnvHint("openai-codex")).toBeUndefined();
});
