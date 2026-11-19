import { useEffect, useState } from "react";
import type { ProjectBranches } from "@plugins/projects/contract";
import { errorMessage } from "@/lib/api";
import { projectBranches } from "./commands";

/** The git branches of project `projectId`, loaded while it is set. */
export function useProjectBranches(projectId: string | null) {
  const [value, setValue] = useState<{
    id: string;
    branches?: ProjectBranches;
    error?: string;
  }>();
  useEffect(() => {
    if (!projectId) return;
    const controller = new AbortController();
    void projectBranches(projectId, controller.signal).then(
      (branches) => {
        if (!controller.signal.aborted) setValue({ id: projectId, branches });
      },
      (reason) => {
        if (!controller.signal.aborted)
          setValue({ id: projectId, error: errorMessage(reason) });
      },
    );
    return () => controller.abort();
  }, [projectId]);
  const current = value?.id === projectId ? value : undefined;
  return { branches: current?.branches, error: current?.error };
}
