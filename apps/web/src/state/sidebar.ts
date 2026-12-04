import type { CatalogRow } from "@plugins/conversations/contract";
import type { Project } from "@plugins/projects/contract";
import { createMemo } from "solid-js";
import type { AppData } from "@/data/app-data";

export type Group = "attention" | "working" | "settled";

export type SidebarRow = {
  row: CatalogRow;
  group: Group;
  unread: boolean;
  projectName: string;
};

/** Which group a row belongs to: working beats settled, and everything else needs the owner. */
export function groupOf(row: CatalogRow, working: boolean | undefined): Group {
  if (working) return "working";
  if (row.settled) return "settled";
  return "attention";
}

export function projectName(
  projectId: string | null,
  projects: readonly Project[] | undefined,
) {
  if (projectId === null) return "No project";
  const project = projects?.find((p) => p.id === projectId);
  return project ? project.name : projects ? "Project removed" : "";
}

/** The sidebar's conversations, by group. */
export function createSidebarGroups(data: AppData) {
  const rows = createMemo((): SidebarRow[] => {
    const statuses = data.conversations.statuses();
    const projects = data.projects.projects();
    return (data.conversations.list()?.rows ?? []).map((row) => ({
      row,
      group: groupOf(row, statuses?.[row.id]?.working),
      unread: row.lastAnswer > row.readThrough,
      projectName: projectName(row.projectId, projects),
    }));
  });
  return createMemo(() => {
    const result: Record<Group, SidebarRow[]> = {
      attention: [],
      working: [],
      settled: [],
    };
    for (const entry of rows()) result[entry.group].push(entry);
    return result;
  });
}
