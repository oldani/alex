import { useWatch } from "@earendil-works/chord/react";
import {
  Projects,
  type Project,
} from "../../../../backend/plugins/projects/contract";
import { useCallback, useState } from "react";
import { useContract } from "@/lib/chord";
import { errorMessage } from "@/lib/api";
import { useOptimisticCall } from "@/lib/optimistic";
import { removeProject, renameProject } from "./commands";
const empty: Project[] = [];
/** A project edit by ID: a new name, or removed. */
type Edit = { id: string; name: string } | { id: string; removed: true };
function applyProject(projects: Project[] | undefined, edit: Edit) {
  return "removed" in edit
    ? projects?.filter((project) => project.id !== edit.id)
    : projects?.map((project) =>
        project.id === edit.id ? { ...project, name: edit.name } : project,
      );
}
export function useProjects() {
  const { ref, error } = useContract(Projects, {});
  const [actionError, setActionError] = useState("");
  const fail = useCallback(
    (reason: unknown) => setActionError(errorMessage(reason)),
    [],
  );
  const [projects, guess] = useOptimisticCall(
    useWatch(ref?.projects),
    applyProject,
    fail,
  );
  return {
    projects: projects ?? empty,
    projectsLoading: projects === undefined,
    projectsError: error || actionError,
    /** Renames and removes show at once; their calls await the table, a failure rolls back. */
    renameProject(id: string, name: string) {
      setActionError("");
      guess({ id, name: name.trim() }, () => renameProject(id, name));
    },
    removeProject(id: string) {
      setActionError("");
      guess({ id, removed: true }, () => removeProject(id));
    },
    reloadProjects: () => {
      setActionError("");
      ref?.retry();
    },
  };
}
export type ProjectsData = ReturnType<typeof useProjects>;
