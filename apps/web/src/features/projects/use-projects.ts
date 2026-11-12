import { useWatch } from "@earendil-works/chord/react";
import {
  Projects,
  type Project,
} from "../../../../backend/plugins/projects/contract";
import { useContract } from "@/lib/chord";
const empty: Project[] = [];
export function useProjects() {
  const { ref, error } = useContract(Projects, {});
  const projects = useWatch(ref?.projects);
  return {
    projects: projects ?? empty,
    projectsLoading: projects === undefined,
    projectsError: error,
    reloadProjects: () => ref?.retry(),
  };
}
export type ProjectsData = ReturnType<typeof useProjects>;
