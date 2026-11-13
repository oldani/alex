import type { ProviderStatus } from "@plugins/providers/contract";

/** Preserve registry order within both sections, including credentials needing repair. */
export function providerList(providers: readonly ProviderStatus[]) {
  const connected: ProviderStatus[] = [];
  const available: ProviderStatus[] = [];
  for (const provider of providers) {
    (provider.active || provider.stored || provider.error
      ? connected
      : available
    ).push(provider);
  }
  return { connected, available };
}

const ENV_HINTS = new Map([
  ["anthropic", "ANTHROPIC_API_KEY"],
  ["opencode", "OPENCODE_API_KEY"],
  ["opencode-go", "OPENCODE_API_KEY"],
  ["openrouter", "OPENROUTER_API_KEY"],
  ["xai", "XAI_API_KEY"],
  ["deepseek", "DEEPSEEK_API_KEY"],
  ["meta", "META_API_KEY"],
  ["vercel-ai-gateway", "AI_GATEWAY_API_KEY"],
]);
export function providerEnvHint(id: string) {
  return ENV_HINTS.get(id);
}
