import { useEffect, useState } from "react";
import type { Project } from "@alex/protocol";
import { socketClient } from "@/lib/socket";
import { projectsValidator } from "./schemas";
const empty: Project[] = [];
export function useProjects() {
  const [projects, setProjects] = useState<Project[]>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: retry explicitly reacquires the topic.
  useEffect(
    () =>
      socketClient.subscribe(
        { kind: "projects" },
        {
          message(update) {
            if (update.t === "value") {
              if (!projectsValidator.check(update.value))
                throw new Error("Invalid projects snapshot");
              setProjects(update.value);
              setError("");
            } else if (update.t === "error") setError(update.error.message);
          },
        },
      ),
    [revision],
  );
  return {
    projects: projects ?? empty,
    projectsLoading: projects === undefined,
    projectsError: error,
    reloadProjects: () => setRevision((n) => n + 1),
  };
}
export type ProjectsData = ReturnType<typeof useProjects>;
