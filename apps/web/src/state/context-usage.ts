/** Room Durable keeps free for the answer: with compaction on, a turn compacts above `contextWindow - RESERVE`. */
export const COMPACTION_RESERVE = 16384;

export type ContextLevel = "ok" | "warn" | "full";

export type ContextUsage = {
  tokens: number;
  window: number;
  /** 0 to 1, capped. */
  fraction: number;
  /** `warn` from 80%; `full` past the compaction point, or from 95% without compaction. */
  level: ContextLevel;
  /** Tokens left before what `until` names. */
  remaining: number;
  until: "compaction" | "limit";
};

/** How full a branch's context is against the model's window, and how far it is from compaction or the limit. */
export function contextUsage(
  tokens: number,
  window: number,
  compaction: boolean,
): ContextUsage {
  const fraction = Math.min(1, tokens / window);
  const end = compaction ? window - COMPACTION_RESERVE : window;
  const full = compaction ? tokens >= end : fraction >= 0.95;
  return {
    tokens,
    window,
    fraction,
    level: full ? "full" : fraction >= 0.8 ? "warn" : "ok",
    remaining: Math.max(0, end - tokens),
    until: compaction ? "compaction" : "limit",
  };
}

/** Tokens as "148.2k", "200k" or "2.41M". */
export function formatTokens(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e5) return `${Math.round(n / 1000)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}
