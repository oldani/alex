import { useCallback, useEffect, useMemo, useState } from "react";
import type { ConversationSummary } from "@alex/protocol";
import { api, errorMessage } from "@/lib/api";
import type { ProjectsData } from "@/features/projects/use-projects";
import { summariesValidator } from "./schemas";

const EMPTY: ConversationSummary[] = [];

/** The sidebar list from the `conversations` topic, with the project filter and search. */
export function useConversationList(projects: ProjectsData) {
  const [rows, setRows] = useState<ConversationSummary[]>();
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    // The removed API fails normally in phase 2. Phase 3 replaces this with worker contracts.
    void api<unknown>("GET", "/api/conversations", undefined, abort.signal)
      .then((value) => {
        if (!summariesValidator.check(value))
          throw new Error("Invalid conversation list");
        if (!abort.signal.aborted) {
          setRows(value);
          setError("");
        }
      })
      .catch((error) => {
        if (!abort.signal.aborted) setError(errorMessage(error));
      });
    return () => abort.abort();
  }, []);
  const { projects: all, projectsLoading } = projects;
  const projectName = useCallback(
    (id: string | null) =>
      id === null
        ? "No project"
        : (all.find((row) => row.id === id)?.name ??
          (projectsLoading ? "" : "Project removed")),
    [all, projectsLoading],
  );
  const conversations = rows ?? EMPTY;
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
    error,
    filter,
    setFilter,
    query,
    setQuery,
    projectName,
    visible,
  };
}
export type ConversationList = ReturnType<typeof useConversationList>;
