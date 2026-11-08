import { useEffect, useState, useSyncExternalStore } from "react";
import { useLocation, useRoute, useSearch } from "wouter";
import { workspaceData } from "./mock-store";
import type { WorkspaceData } from "./data";
import type { ModelSelection, ThinkingLevel } from "@alex/protocol";
import { useProviders } from "@/features/providers/use-providers";
import {
  clampThinking,
  findModel,
  modelKey,
  selection,
  nextItem,
} from "@/features/providers/model-selection";
import { errorMessage } from "@/lib/api";
import { useProjects } from "@/features/projects/use-projects";
import {
  addProject as addRealProject,
  renameProject,
  removeProject,
} from "@/features/projects/api";

export function useWorkspace(data: WorkspaceData = workspaceData) {
  const snapshot = useSyncExternalStore(data.subscribe, data.getSnapshot);
  const projectData = useProjects();
  const { projects } = projectData;
  const [, navigate] = useLocation();
  const [, params] = useRoute("/t/:threadId");
  const search = useSearch();
  const thread = snapshot.threads.find((row) => row.id === params?.threadId);
  // Before a thread exists, the URL is the only source of the chosen project.
  const requested = new URLSearchParams(search).get("project");
  const projectId = thread
    ? thread.projectId
    : requested === "none"
      ? null
      : requested;
  const project = projects.find((row) => row.id === projectId);
  const {
    models,
    settings,
    providersError: modelsError,
    reload: reloadModels,
  } = useProviders();
  const [chosen, setChosen] = useState<ModelSelection>();
  const [chosenThinking, setChosenThinking] = useState<ThinkingLevel>();
  const requestedModel = chosen ?? settings?.defaultModel;
  const selectedModel = findModel(models, requestedModel) ?? models?.[0];
  const model = selectedModel ? selection(selectedModel) : null;
  const thinkingLevels = selectedModel?.thinkingLevels ?? [];
  const thinking = clampThinking(
    thinkingLevels,
    chosenThinking ?? settings?.defaultThinking ?? "medium",
  );
  const modelFallback =
    !!requestedModel && !!model && modelKey(requestedModel) !== modelKey(model);
  function setModel(next: ModelSelection) {
    setChosen(next);
    setChosenThinking(
      clampThinking(findModel(models, next)?.thinkingLevels ?? [], thinking),
    );
  }
  function cycleModel() {
    if (!models || !selectedModel) return;
    const next = nextItem(models, selectedModel);
    if (next) setModel(selection(next));
  }
  function cycleThinking() {
    const next = nextItem(thinkingLevels, thinking);
    if (next) setChosenThinking(next);
  }
  const [filter, setFilter] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  // Bumped by New chat so a fresh draft discards the previous one.
  const [draftId, setDraftId] = useState(0);
  const reportError = (reason: unknown) => setError(errorMessage(reason));
  useEffect(() => {
    void data.load().catch((reason) => setError(errorMessage(reason)));
  }, [data]);
  // Keeps the mock's `?latency=` knob across navigation; goes with the mock.
  function go(path: string) {
    const latency = new URLSearchParams(window.location.search).get("latency");
    navigate(
      path +
        (latency === null
          ? ""
          : `${path.includes("?") ? "&" : "?"}latency=${latency}`),
    );
  }
  function goToDraft(id: string | null) {
    go(`/?project=${encodeURIComponent(id ?? "none")}`);
  }
  function select(id: string) {
    go(`/t/${encodeURIComponent(id)}`);
  }
  function newChat() {
    setChosen(undefined);
    setChosenThinking(undefined);
    setDraftId((id) => id + 1);
    const only = filter.length === 1 ? filter[0] : undefined;
    goToDraft(only === undefined ? projectId : only === "none" ? null : only);
  }
  function setProject(id: string | null) {
    if (!thread) goToDraft(id);
  }
  async function addProject(path: string) {
    const added = await addRealProject(path);
    setProject(added.id);
  }
  async function send(input: { text: string; attachments: string[] }) {
    setError("");
    if (!model) return false;
    try {
      const id = await data.send({
        ...input,
        threadId: thread?.id ?? null,
        projectId,
        model,
        thinking,
      });
      select(id);
      return true;
    } catch (reason) {
      reportError(reason);
      return false;
    }
  }
  async function settle() {
    if (!thread || thread.status === "working") return;
    const status = thread.status === "settled" ? "waiting" : "settled";
    setError("");
    try {
      await data.setThreadStatus({ threadId: thread.id, status });
    } catch (reason) {
      reportError(reason);
    }
  }
  const projectName = (id: string | null) =>
    id === null
      ? "No project"
      : (projects.find((p) => p.id === id)?.name ??
        // Unknown until the first projects snapshot arrives.
        (projectData.projectsLoading ? "" : "Project removed"));
  const visible = snapshot.threads.filter(
    (row) =>
      (!filter.length || filter.includes(row.projectId ?? "none")) &&
      `${row.title} ${projectName(row.projectId)}`
        .toLowerCase()
        .includes(query.toLowerCase()),
  );
  return {
    ...snapshot,
    ...projectData,
    renameProject,
    removeProject,
    data,
    thread,
    composerKey: thread?.id ?? `draft-${draftId}`,
    project,
    projectId,
    projectName,
    model,
    models: models ?? [],
    modelsLoading: models === undefined,
    modelsError,
    reloadModels,
    selectedModel,
    modelFallback,
    setModel,
    cycleModel,
    thinking,
    thinkingLevels,
    setThinking: setChosenThinking,
    cycleThinking,
    filter,
    setFilter,
    query,
    setQuery,
    error,
    visible,
    select,
    newChat,
    setProject,
    addProject,
    send,
    settle,
    running: thread?.status === "working",
    stop: () => {
      if (thread) void data.stop(thread.id).catch(reportError);
    },
  };
}
export type Workspace = ReturnType<typeof useWorkspace>;
