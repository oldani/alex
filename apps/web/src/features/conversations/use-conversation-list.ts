import { useCallback, useMemo, useState } from "react";
import { usePageState, useWatch } from "@earendil-works/chord/react";
import {
  Conversations,
  type CatalogRow,
} from "@plugins/conversations/contract";
import { ConversationStatus } from "@plugins/status/contract";
import { useContract } from "@/lib/chord";
import { errorMessage } from "@/lib/api";
import { useOptimisticCall } from "@/lib/optimistic";
import * as commands from "./commands";
import type { ProjectsData } from "@/features/projects/use-projects";
/** A sidebar row: its catalog row with the status dot. */
export type ConversationSummary = CatalogRow & {
  status: "working" | "waiting" | "settled";
  /** An answer arrived after what this owner last read. */
  unread: boolean;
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
  const [actionError, setActionError] = useState("");
  const fail = useCallback(
    (error: unknown) => setActionError(errorMessage(error)),
    [],
  );
  // The rows' guesses live where the sidebar's rows come from; the header reads them from here too.
  const [shownRows, guess] = useOptimisticCall(rows, applyRow, fail);
  const conversations = useMemo<ConversationSummary[]>(
    () =>
      shownRows?.map((row) => ({
        ...row,
        unread: row.lastAnswer > row.readThrough,
        status: statuses?.[row.id]?.working
          ? "working"
          : row.settled
            ? "settled"
            : "waiting",
      })) ?? [],
    [shownRows, statuses],
  );
  // Kept for the page's life: a reconnect or route change remounts nothing that loses them.
  const [filter, storeFilter] = usePageState<string[]>(
      "alex.sidebar.filter",
      [],
    ),
    [query, setQuery] = usePageState("alex.sidebar.query", "");
  const setFilter = useCallback(
    (next: string[] | ((previous: string[]) => string[])) =>
      storeFilter(typeof next === "function" ? next(filter) : next),
    [filter, storeFilter],
  );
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
    error: catalog.error || status.error || actionError,
    clearError: () => setActionError(""),
    /** Renames at once; the call awaits the worker's document and the catalog, a failure rolls back. */
    rename(id: string, title: string) {
      setActionError("");
      guess({ id, title: title.trim() }, () =>
        commands.updateConversation(id, { title }),
      );
    },
    settle(id: string, settled: boolean) {
      setActionError("");
      guess({ id, settled }, () =>
        commands.updateConversation(id, { settled }),
      );
    },
    filter,
    setFilter,
    query,
    setQuery,
    projectName,
    visible,
  };
}
/** A row edit by ID. */
function applyRow(
  rows: readonly CatalogRow[] | undefined,
  edit: Pick<CatalogRow, "id"> & Partial<Pick<CatalogRow, "title" | "settled">>,
) {
  return rows?.map((row) => (row.id === edit.id ? { ...row, ...edit } : row));
}
export type ConversationList = ReturnType<typeof useConversationList>;
