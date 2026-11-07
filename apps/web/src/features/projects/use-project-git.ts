import { useEffect, useState } from "react";
import type { GitStatus } from "@alex/protocol";
import { ApiError, errorMessage } from "@/lib/api";
import { gitStatus } from "./api";
export function useProjectGit(projectId: string | null) {
  const [revision, setRevision] = useState(0);
  const [value, setValue] = useState<{
    id: string;
    status?: GitStatus;
    error?: string;
  }>();
  // biome-ignore lint/correctness/useExhaustiveDependencies: composer focus refreshes current checkout.
  useEffect(() => {
    if (!projectId) return;
    const controller = new AbortController();
    void gitStatus(projectId, controller.signal).then(
      (status) => {
        if (!controller.signal.aborted) setValue({ id: projectId, status });
      },
      (reason) => {
        if (!controller.signal.aborted)
          setValue({
            id: projectId,
            ...(reason instanceof ApiError && reason.code === "not_git"
              ? {}
              : { error: errorMessage(reason) }),
          });
      },
    );
    return () => controller.abort();
  }, [projectId, revision]);
  return {
    status: value?.id === projectId ? value.status : undefined,
    error: value?.id === projectId ? value.error : undefined,
    refresh: () => setRevision((n) => n + 1),
  };
}
