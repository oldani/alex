import { useCallback, useMemo, useState } from "react";
import { useWatch } from "@earendil-works/chord/react";
import {
  Conversations,
  type CatalogRow,
} from "@plugins/conversations/contract";
import { ConversationStatus } from "@plugins/status/contract";
import { useContract } from "@/lib/chord";
import type { ProjectsData } from "@/features/projects/use-projects";
/** A sidebar row: its catalog row with the status dot. */
export type ConversationSummary = CatalogRow & {
  status: "working" | "waiting" | "settled";
};
export function useConversationList(projects: ProjectsData) {
  const catalog = useContract(Conversations, {}),
    status = useContract(ConversationStatus, {});
  const rows = useWatch(
    catalog.ref?.variant === "owner" ? catalog.ref.list : undefined,
  );
  const statuses = useWatch(
    status.ref?.variant === "owner" ? status.ref.statuses : undefined,
  );
  const conversations = useMemo<ConversationSummary[]>(
    () =>
      rows?.map((row) => ({
        ...row,
        status: statuses?.[row.id]?.working
          ? "working"
          : row.settled
            ? "settled"
            : "waiting",
      })) ?? [],
    [rows, statuses],
  );
  const [filter, setFilter] = useState<string[]>([]),
    [query, setQuery] = useState("");
  const { projects: all, projectsLoading } = projects;
  const projectName = useCallback(
    (id: string | null) =>
      id === null
        ? "No project"
        : (all.find((p) => p.id === id)?.name ??
          (projectsLoading ? "" : "Project removed")),
    [all, projectsLoading],
  );
  const visible = useMemo(
    () =>
      conversations.filter(
        (row) =>
          (!filter.length || filter.includes(row.projectId ?? "none")) &&
          `${row.title} ${projectName(row.projectId)}`
            .toLowerCase()
            .includes(query.toLowerCase()),
      ),
    [conversations, filter, query, projectName],
  );
  return {
    conversations,
    loaded: rows !== undefined,
    error: catalog.error || status.error,
    filter,
    setFilter,
    query,
    setQuery,
    projectName,
    visible,
  };
}
export type ConversationList = ReturnType<typeof useConversationList>;
