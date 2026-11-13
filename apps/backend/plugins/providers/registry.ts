import {
  builtinProviders,
  type BuiltinProvider,
} from "@earendil-works/pi-ai/providers/all";

/** The providers Alex offers, in display order. A renamed pi-ai ID fails typechecking. */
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
] satisfies BuiltinProvider[];
// pi-ai exposes every factory through one module; building them all is cheap and keeps one host package.
const all = builtinProviders();
export const PROVIDERS = IDS.flatMap((id) => all.filter((p) => p.id === id));
