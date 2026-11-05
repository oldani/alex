import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useLocation, useRoute, useSearch } from "wouter";
import { toast } from "sonner";
import { workspaceData } from "./mock-store";
import type { WorkspaceData } from "./data";

export function useWorkspace(data: WorkspaceData = workspaceData) {
  const snapshot = useSyncExternalStore(data.subscribe, data.getSnapshot);
  const [, navigate] = useLocation();
  const [, params] = useRoute("/t/:threadId");
  const search = useSearch();
  const thread = snapshot.threads.find((row) => row.id === params?.threadId);
  const [draftProject, setDraftProject] = useState<string | null>("alex");
  const projectId = thread ? thread.projectId : draftProject;
  const project = snapshot.projects.find((row) => row.id === projectId);
  const [draft, setDraft] = useState("");
  const [attachments, setAttachments] = useState<string[]>([]);
  const [model, setModel] = useState("Sonnet 4.5");
  const [thinking, setThinking] = useState("Medium");
  const [filter, setFilter] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState(false);
  const sending = useRef(false);
  const composer = useRef<HTMLTextAreaElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    void data.load().catch((error) => toast.error(String(error)));
  }, [data]);
  useEffect(() => {
    if (params) return;
    const requested = new URLSearchParams(search).get("project");
    if (requested !== null)
      setDraftProject(requested === "none" ? null : requested);
  }, [search, params?.threadId]);
  function go(path: string) {
    const latency = new URLSearchParams(window.location.search).get("latency");
    navigate(
      path +
        (latency === null
          ? ""
          : (path.includes("?") ? "&" : "?") + "latency=" + latency),
    );
  }
  function select(id: string) {
    setDraftProject(projectId);
    setDraft("");
    setAttachments([]);
    go("/t/" + encodeURIComponent(id));
  }
  function newChat() {
    const selectedProject = filter.length === 1 ? filter[0] : projectId;
    setDraftProject(
      selectedProject === "none" ? null : (selectedProject ?? null),
    );
    setDraft("");
    setAttachments([]);
    go("/?project=" + encodeURIComponent(selectedProject ?? "none"));
  }
  async function setProject(id: string | null) {
    if (thread)
      await data.setThreadProject({ threadId: thread.id, projectId: id });
    else {
      setDraftProject(id);
      go("/?project=" + encodeURIComponent(id ?? "none"));
    }
  }
  async function addProject(path: string) {
    const added = await data.addProject(path);
    await setProject(added.id);
    toast.success("Project added", { description: added.name });
  }
  async function send() {
    if (!draft.trim() || thread?.status === "working" || sending.current)
      return;
    sending.current = true;
    setPending(true);
    try {
      const id = await data.send({
        threadId: thread?.id ?? null,
        projectId: projectId ?? null,
        text: draft.trim(),
        attachments,
        model,
        thinking,
      });
      setDraft("");
      setAttachments([]);
      go("/t/" + id);
    } catch (error) {
      toast.error(String(error));
    } finally {
      sending.current = false;
      setPending(false);
    }
  }
  async function settle() {
    if (!thread || thread.status === "working") return;
    const status = thread.status === "settled" ? "waiting" : "settled";
    await data.setThreadStatus({ threadId: thread.id, status });
    toast.success(status === "settled" ? "Thread settled" : "Thread reopened");
  }
  const visible = snapshot.threads.filter(
    (row) =>
      (!filter.length || filter.includes(row.projectId ?? "none")) &&
      (
        row.title +
        " " +
        (snapshot.projects.find((p) => p.id === row.projectId)?.name ??
          "No project")
      )
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  return {
    ...snapshot,
    data,
    thread,
    project,
    projectId,
    draft,
    setDraft,
    attachments,
    setAttachments,
    model,
    setModel,
    thinking,
    setThinking,
    filter,
    setFilter,
    query,
    setQuery,
    pending,
    composer,
    searchInput,
    visible,
    select,
    newChat,
    setProject,
    addProject,
    send,
    settle,
    running: thread?.status === "working",
    stop: () => {
      if (thread) void data.stop(thread.id);
    },
  };
}
export type Workspace = ReturnType<typeof useWorkspace>;
