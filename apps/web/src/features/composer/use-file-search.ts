import { useEffect, useState } from "react";
import type { FileSuggestion } from "@plugins/projects/contract";
import type { ResourceSource } from "@plugins/resources/contract";
import { errorMessage } from "@/lib/api";
import { searchFiles } from "./api";

/** Wait this long after typing before asking, so each keystroke doesn't cost a request. */
const DEBOUNCE_MS = 60;

/**
 * Files matching `query` (`undefined`: not searching). Earlier results stay while a newer search runs, so the list
 * doesn't flicker; `unavailable` means the source has no folder yet (a draft without a project).
 */
export function useFileSearch(
  source: ResourceSource,
  query: string | undefined,
) {
  const sourceKey = JSON.stringify(source);
  const [state, setState] = useState<{
    items: FileSuggestion[];
    truncated: boolean;
    unavailable?: boolean;
    error?: string;
    for: string;
  }>();
  useEffect(() => {
    if (query === undefined) return;
    const key = `${sourceKey}\n${query}`;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const request = searchFiles(
        JSON.parse(sourceKey) as ResourceSource,
        query,
        controller.signal,
      );
      if (!request) {
        setState({ items: [], truncated: false, unavailable: true, for: key });
        return;
      }
      request.then(
        (result) => {
          if (!controller.signal.aborted) setState({ ...result, for: key });
        },
        (reason) => {
          if (!controller.signal.aborted)
            setState({
              items: [],
              truncated: false,
              error: errorMessage(reason),
              for: key,
            });
        },
      );
    }, DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [sourceKey, query]);
  return {
    items: state?.items ?? [],
    truncated: state?.truncated ?? false,
    unavailable: state?.unavailable ?? false,
    error: state?.error,
    loading: query !== undefined && state?.for !== `${sourceKey}\n${query}`,
  };
}
