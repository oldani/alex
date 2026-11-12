import { useEffect, useState } from "react";
import type { ResourceSource } from "@plugins/resources/contract";
import type { ResourceSummary as Resources } from "@plugins/resources/contract";
import { errorMessage } from "@/lib/api";
import { getResources } from "./api";

export const resourceSource = (
  conversationId: string | undefined,
  projectId: string | null,
): ResourceSource =>
  conversationId
    ? { conversationId }
    : projectId
      ? { projectId }
      : ({} as ResourceSource);

/**
 * What the conversation (or the draft's project) loads. The backend resolves it when asked, so `refresh()` (on
 * composer focus, or opening the panel) shows edits to AGENTS.md, skills, or templates.
 */
export function useResources(source: ResourceSource) {
  const key = JSON.stringify(source);
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{
    key: string;
    value?: Resources;
    error?: string;
  }>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` is the source; `revision` asks again.
  useEffect(() => {
    const controller = new AbortController();
    getResources(JSON.parse(key) as ResourceSource, controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) setState({ key, value });
      },
      (reason) => {
        if (!controller.signal.aborted)
          setState((previous) => ({
            key,
            ...(previous?.key === key && previous.value
              ? { value: previous.value }
              : {}),
            error: errorMessage(reason),
          }));
      },
    );
    return () => controller.abort();
  }, [key, revision]);
  const current = state?.key === key ? state : undefined;
  return {
    resources: current?.value,
    error: current?.error,
    loading: !current,
    refresh: () => setRevision((n) => n + 1),
  };
}
export type ResourcesState = ReturnType<typeof useResources>;
