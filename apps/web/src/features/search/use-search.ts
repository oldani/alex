import { useEffect, useState } from "react";
import {
  BACKGROUND_CONTEXT,
  withAbortSignal,
} from "@earendil-works/chord/context";
import { Search, type SearchResults } from "@plugins/search/contract";
import { withContract } from "@/lib/chord";
import { errorMessage } from "@/lib/api";

/** Wait this long after typing before asking. */
const DEBOUNCE_MS = 150;

/**
 * Shared server search. The sidebar keeps earlier results while a query runs; the palette only shows current
 * conversation matches, or recent conversations when its input is empty.
 */
export function useSearch(
  query: string,
  /** The sidebar's project filter (`"none"`: no project); empty: every conversation. */
  filter: readonly string[],
  { mode, enabled = true }: { mode?: "conversations"; enabled?: boolean } = {},
) {
  const trimmed = query.trim();
  // The server applies the scope before its limit, so a filtered search still finds its best matches.
  const scope = filter.length
    ? JSON.stringify(filter.map((each) => (each === "none" ? null : each)))
    : "";
  const key = `${mode ?? ""}\n${scope}\n${trimmed}`;
  const active = enabled && (!!trimmed || mode === "conversations");
  const [state, setState] = useState<{
    results?: SearchResults;
    error?: string;
    for: string;
  }>();
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const timer = setTimeout(
      () => {
        const ctx = withAbortSignal(controller.signal, BACKGROUND_CONTEXT);
        withContract(Search, {}, (ref) => {
          if (ref.variant !== "owner") throw new Error("Search is unavailable");
          return ref.search(
            {
              query: trimmed,
              ...(mode ? { mode } : {}),
              ...(scope
                ? { projects: JSON.parse(scope) as (string | null)[] }
                : {}),
            },
            ctx,
          );
        }).then(
          (results) => {
            if (!controller.signal.aborted) setState({ results, for: key });
          },
          (reason) => {
            if (!controller.signal.aborted)
              setState({ error: errorMessage(reason), for: key });
          },
        );
      },
      trimmed ? DEBOUNCE_MS : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [active, trimmed, scope, key, mode]);
  const current = state?.for === key;
  return {
    active,
    results:
      active && (mode !== "conversations" || current)
        ? state?.results
        : undefined,
    error: active && current ? state?.error : undefined,
    loading: active && !current,
  };
}
