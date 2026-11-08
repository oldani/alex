import { useCallback, useEffect, useMemo, useState } from "react";
import type { ConversationSummary } from "@alex/protocol";
import { socketClient } from "@/lib/socket";
import type { ProjectsData } from "@/features/projects/use-projects";
import { summariesValidator } from "./schemas";

const EMPTY: ConversationSummary[] = [];

/** The sidebar list from the `conversations` topic, with the project filter and search. */
export function useConversationList(projects: ProjectsData) {
  const [rows, setRows] = useState<ConversationSummary[]>();
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  useEffect(
    () =>
      socketClient.subscribe(
        { kind: "conversations" },
        {
          message(message) {
            if (message.t === "value") {
              if (!summariesValidator.check(message.value))
                throw new Error("Invalid conversation list");
              setRows(message.value);
              setError("");
            } else if (message.t === "error") setError(message.error.message);
          },
        },
      ),
    [],
  );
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
