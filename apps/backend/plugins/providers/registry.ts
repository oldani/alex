import { builtinProviders } from "@earendil-works/pi-ai/providers/all";

/** The providers Alex offers, in display order. */
const IDS = [
  "openai-codex",
  "anthropic",
  "opencode",
  "opencode-go",
  "openrouter",
  "xai",
  "deepseek",
  "meta",
  "vercel-ai-gateway",
];
const all = builtinProviders();
export const PROVIDERS = IDS.flatMap((id) => all.filter((p) => p.id === id));
