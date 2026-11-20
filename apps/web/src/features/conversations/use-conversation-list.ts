import { useCallback, useMemo, useRef, useState } from "react";
import { usePageState, useWatch } from "@earendil-works/chord/react";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import {
  ConversationListView,
  type CatalogRow,
} from "@plugins/conversations/contract";
import { ConversationStatus } from "@plugins/status/contract";
import { useContract } from "@/lib/chord";
import { errorMessage } from "@/lib/api";
import { uuidv7 } from "@/lib/ids";
import { useOptimisticCall } from "@/lib/optimistic";
import * as commands from "./commands";
import type { ProjectsData } from "@/features/projects/use-projects";
/** A sidebar row: its catalog row with the status dot. */
export type ConversationSummary = CatalogRow & {
  status: "working" | "waiting" | "settled";
  /** An answer arrived after what this owner last read. */
  unread: boolean;
};
type ConversationEdit = Partial<Pick<CatalogRow, "title" | "settled">>;
const NO_EDITS: ReadonlyMap<string, ConversationEdit> = new Map();

function applyEdit(
  edits: ReadonlyMap<string, ConversationEdit>,
  { id, ...change }: ConversationEdit & Pick<CatalogRow, "id">,
) {
  return new Map(edits).set(id, { ...edits.get(id), ...change });
}

export function useConversationList(projects: ProjectsData) {
  const [view] = useState(uuidv7);
  // The search query goes to the search plugin; the sidebar and search share the project filter.
  const [filter, storeFilter] = usePageState<string[]>(
      "alex.sidebar.filter",
      [],
    ),
    [query, setQuery] = usePageState("alex.sidebar.query", "");
  const catalog = useContract(ConversationListView, {
    view,
    scope: JSON.stringify(
      [...filter].sort().map((id) => (id === "none" ? null : id)),
    ),
  });
  const owner = catalog.ref?.variant === "owner" ? catalog.ref : undefined;
  const page = useWatch(owner?.list);
  const rows = page?.rows;
  const status = useContract(ConversationStatus, {});
  type Owner = NonNullable<typeof owner>;
  const pending = useRef(new Set<Owner>());
  const [paging, setPaging] = useState<{
    owner: Owner;
    kind: "loading" | "done" | "failed";
  }>();
  const currentPage = paging?.owner === owner ? paging : undefined;
  async function loadOlder() {
    if (!owner || !page?.moreAfter || pending.current.has(owner)) return;
    pending.current.add(owner);
    setPaging({ owner, kind: "loading" });
    try {
      await owner.loadOlder(BACKGROUND_CONTEXT);
      setPaging((value) =>
        value?.owner === owner ? { owner, kind: "done" } : value,
      );
    } catch {
      setPaging((value) =>
        value?.owner === owner ? { owner, kind: "failed" } : value,
      );
    } finally {
      pending.current.delete(owner);
    }
  }
  const statuses = useWatch(
    status.ref?.variant === "owner" ? status.ref.statuses : undefined,
  );
  const [actionError, setActionError] = useState("");
  const fail = useCallback(
    (error: unknown) => setActionError(errorMessage(error)),
    [],
  );
  // One pending edit per conversation, shared with the header even when its row isn't loaded here.
  const [edits, guess] = useOptimisticCall(NO_EDITS, applyEdit, fail);
  const conversations = useMemo<ConversationSummary[]>(
    () =>
      rows?.map((row) => {
        const shown = { ...row, ...edits.get(row.id) };
        return {
          ...shown,
          unread: row.lastAnswer > row.readThrough,
          status: statuses?.[row.id]?.working
            ? "working"
            : shown.settled
              ? "settled"
              : "waiting",
        };
      }) ?? [],
    [rows, statuses, edits],
  );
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
  return {
    conversations,
    edits,
    loaded: rows !== undefined,
    hasOlder: page?.moreAfter === true,
    loadingOlder: currentPage?.kind === "loading",
    loadOlderFailed: currentPage?.kind === "failed",
    loadedOlder: currentPage?.kind === "done",
    loadOlder,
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
  };
}
export type ConversationList = ReturnType<typeof useConversationList>;
