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
 * Server search for `query` (titles, project names, message text) while it is non-empty. Earlier results stay while a
 * newer search runs, so the list doesn't flicker.
 */
export function useMessageSearch(
  query: string,
  /** The sidebar's project filter (`"none"`: no project); empty: every conversation. */
  filter: readonly string[],
) {
  const trimmed = query.trim();
  // The server applies the scope before its limit, so a filtered search still finds its best matches.
  const scope = filter.length
    ? JSON.stringify(filter.map((each) => (each === "none" ? null : each)))
    : "";
  const key = `${scope}\n${trimmed}`;
  const [state, setState] = useState<{
    results?: SearchResults;
    error?: string;
    for: string;
  }>();
  useEffect(() => {
    if (!trimmed) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const ctx = withAbortSignal(controller.signal, BACKGROUND_CONTEXT);
      withContract(Search, {}, (ref) => {
        if (ref.variant !== "owner") throw new Error("Search is unavailable");
        return ref.search(
          {
            query: trimmed,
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
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [trimmed, scope, key]);
  return {
    active: !!trimmed,
    results: trimmed ? state?.results : undefined,
    error: trimmed && state?.for === key ? state.error : undefined,
    loading: !!trimmed && state?.for !== key,
  };
}
