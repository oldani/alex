import { useMemo, useState } from "react";
import { useLocation, useRoute, useSearch } from "wouter";
import type {
  ModelSelection,
  ThinkingLevel,
  SubmitBody,
  UpdateConversationBody,
} from "@alex/protocol";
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
import { useConversations } from "./use-conversations";
import { useConversation, useConversationMeta } from "./use-conversation";
import * as commands from "./api";
import { isBusy } from "./selectors";

export function useConversationWorkspace() {
  const list = useConversations();
  const projectData = useProjects();
  const { projects } = projectData;
  const [, navigate] = useLocation();
  const [, params] = useRoute("/c/:conversationId");
  const id = params?.conversationId;
  const summary = list.conversations.find((row) => row.id === id);
  const current = useConversation(id);
  const agentDoc = current.view?.docs["pi.agent"];
  const metadata = useConversationMeta(id, agentDoc);
  const running = current.view
    ? isBusy(current.view)
    : summary?.status === "working";
  // REST metadata is fetched once (and on pi.agent changes); live fields come from the index and view.
  const conversation = metadata.meta && {
    ...metadata.meta,
    ...summary,
    status: running
      ? ("working" as const)
      : (summary?.status ?? metadata.meta.status) === "settled"
        ? ("settled" as const)
        : ("waiting" as const),
    projectMissing:
      metadata.meta.projectMissing ||
      (!!summary?.projectId &&
        !projectData.projectsLoading &&
        !projects.some((project) => project.id === summary.projectId)),
  };
  const search = useSearch();
  const requested = new URLSearchParams(search).get("project");
  const projectId = conversation
    ? conversation.projectId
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
  const requestedModel = id
    ? (agentDoc?.model ?? metadata.meta?.model)
    : (chosen ?? settings?.defaultModel);
  const selectedModel =
    findModel(models, requestedModel) ?? (!id ? models?.[0] : undefined);
  const model = selectedModel
    ? selection(selectedModel)
    : (requestedModel ?? null);
  const thinkingLevels = selectedModel?.thinkingLevels ?? [];
  const thinking = clampThinking(
    thinkingLevels,
    id
      ? (agentDoc?.thinkingLevel ?? metadata.meta?.thinking ?? "medium")
      : (chosenThinking ?? settings?.defaultThinking ?? "medium"),
  );
  const modelFallback =
    !id &&
    !!requestedModel &&
    !!model &&
    modelKey(requestedModel) !== modelKey(model);
  const [filter, setFilter] = useState<string[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [draftId, setDraftId] = useState(0);
  const reportError = (reason: unknown) => setError(errorMessage(reason));
  async function update(change: UpdateConversationBody) {
    if (!id) return;
    setError("");
    try {
      await commands.updateConversation(id, change);
    } catch (reason) {
      reportError(reason);
    }
  }
  function setModel(next: ModelSelection) {
    const level = clampThinking(
      findModel(models, next)?.thinkingLevels ?? [],
      thinking,
    );
    if (id) void update({ model: next, thinking: level });
    else {
      setChosen(next);
      setChosenThinking(level);
    }
  }
  function setThinking(next: ThinkingLevel) {
    if (id) void update({ thinking: next });
    else setChosenThinking(next);
  }
  function cycleModel() {
    const next =
      models && (selectedModel ? nextItem(models, selectedModel) : models[0]);
    if (next) setModel(selection(next));
  }
  function cycleThinking() {
    const next = nextItem(thinkingLevels, thinking);
    if (next) setThinking(next);
  }
  function goToDraft(next: string | null) {
    navigate(`/?project=${encodeURIComponent(next ?? "none")}`);
  }
  function select(next: string) {
    navigate(`/c/${encodeURIComponent(next)}`);
  }
  function newChat() {
    setChosen(undefined);
    setChosenThinking(undefined);
    setDraftId((value) => value + 1);
    setError("");
    const only = filter.length === 1 ? filter[0] : undefined;
    goToDraft(only === undefined ? projectId : only === "none" ? null : only);
  }
  function setProject(next: string | null) {
    if (!id) goToDraft(next);
  }
  async function addProject(path: string) {
    setProject((await addRealProject(path)).id);
  }
  async function send(input: { text: string; mode: SubmitBody["mode"] }) {
    if (!model || !selectedModel) return false;
    setError("");
    try {
      if (id)
        await commands.submit(id, { content: input.text, mode: input.mode });
      else {
        const result = await commands.createConversation({
          projectId,
          model,
          thinking,
          content: input.text,
        });
        select(result.conversationId);
      }
      return true;
    } catch (reason) {
      reportError(reason);
      return false;
    }
  }
  const projectName = (next: string | null) =>
    next === null
      ? "No project"
      : (projects.find((row) => row.id === next)?.name ??
        (projectData.projectsLoading ? "" : "Project removed"));
  // Streaming re-renders the workspace on every token; filter the list only when its inputs change.
  // biome-ignore lint/correctness/useExhaustiveDependencies: projectName reads only projects and projectsLoading.
  const visible = useMemo(
    () =>
      list.conversations.filter(
        (row) =>
          (!filter.length || filter.includes(row.projectId ?? "none")) &&
          `${row.title} ${projectName(row.projectId)}`
            .toLowerCase()
            .includes(query.toLowerCase()),
      ),
    [list.conversations, filter, query, projects, projectData.projectsLoading],
  );
  const disabledReason = !selectedModel
    ? models === undefined
      ? "Loading models…"
      : "Connect a provider or choose an available model"
    : project?.missing ||
        (!id && projectId && !project && !projectData.projectsLoading)
      ? "Project folder not found. Choose another project."
      : "";
  return {
    conversations: list.conversations,
    loaded: list.loaded,
    ...projectData,
    renameProject,
    removeProject,
    conversation,
    conversationId: id,
    current,
    conversationLoading:
      !!id && !metadata.meta && !metadata.error && !current.error,
    notFound: metadata.notFound || current.notFound,
    composerKey: id ?? `draft-${draftId}`,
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
    setThinking,
    cycleThinking,
    filter,
    setFilter,
    query,
    setQuery,
    error: error || metadata.error || current.error || list.error,
    disabledReason,
    visible,
    select,
    newChat,
    setProject,
    addProject,
    send,
    settle: () =>
      conversation && update({ settled: conversation.status !== "settled" }),
    rename: (title: string) => update({ title }),
    running,
    stop: () => {
      if (id) void commands.abort(id).catch(reportError);
    },
    continueRun: () => {
      if (id) void commands.continueRun(id).catch(reportError);
    },
    withdraw: (submissionId: string) => {
      if (id) void commands.withdraw(id, submissionId).catch(reportError);
    },
    deleteConversation: async () => {
      if (!id) return false;
      try {
        await commands.deleteConversation(id);
        newChat();
        return true;
      } catch (reason) {
        reportError(reason);
        return false;
      }
    },
  };
}
export type ConversationWorkspace = ReturnType<typeof useConversationWorkspace>;
