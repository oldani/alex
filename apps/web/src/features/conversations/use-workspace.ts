import { useState } from "react";
import { useLocation, useSearch } from "wouter";
import type { SubmitBody } from "@plugins/chat/contract";
import { useProjects } from "@/features/projects/use-projects";
import { addProject as addRealProject } from "@/features/projects/commands";
import { errorMessage } from "@/lib/api";
import { useActiveConversation } from "./use-active-conversation";
import { useConversationList } from "./use-conversation-list";
import { useModelChoice } from "./use-model-choice";
import * as commands from "./commands";
import {
  resourceSource,
  useResources,
} from "@/features/composer/use-resources";

/**
 * Composes the app's conversation state for the layout: the list, the routed conversation, the model
 * choice, and the draft's project. Each part is its own hook, passed to the components that need it.
 */
export function useWorkspace() {
  const projects = useProjects();
  const list = useConversationList(projects);
  const active = useActiveConversation(list, projects);
  const choice = useModelChoice(active);
  const [, navigate] = useLocation();
  const requested = new URLSearchParams(useSearch()).get("project");
  const [draftId, setDraftId] = useState(0);
  const [createError, setCreateError] = useState("");
  const projectId = active.conversation
    ? active.conversation.projectId
    : requested === "none"
      ? null
      : requested;
  const project = projects.projects.find((row) => row.id === projectId);
  const source = resourceSource(active.id, projectId);
  const resources = useResources(source);

  const goToDraft = (next: string | null) =>
    navigate(`/?project=${encodeURIComponent(next ?? "none")}`);
  const select = (id: string) => navigate(`/c/${encodeURIComponent(id)}`);
  function setProject(next: string | null) {
    if (!active.id) goToDraft(next);
  }
  function newChat() {
    choice.reset();
    setDraftId((value) => value + 1);
    setCreateError("");
    active.clearError();
    const only = list.filter.length === 1 ? list.filter[0] : undefined;
    goToDraft(only === undefined ? projectId : only === "none" ? null : only);
  }
  async function send(text: string, mode: SubmitBody["mode"]) {
    const { model } = choice;
    if (!model || !choice.selectedModel) return false;
    if (active.id) return active.submit(text, mode);
    setCreateError("");
    try {
      const { conversationId } = await commands.createConversation({
        projectId,
        model,
        thinking: choice.thinking,
        content: text,
      });
      select(conversationId);
      return true;
    } catch (reason) {
      setCreateError(errorMessage(reason));
      return false;
    }
  }
  const disabledReason = !choice.selectedModel
    ? choice.modelsLoading
      ? "Loading models…"
      : "Connect a provider or choose an available model"
    : project?.missing ||
        (!active.id && projectId && !project && !projects.projectsLoading)
      ? "Project folder not found. Choose another project."
      : "";
  return {
    projects,
    list,
    active,
    choice,
    project,
    projectId,
    /** Where the composer's `@` files, commands, and the Resources panel come from. */
    source,
    resources,
    composerKey: active.id ?? `draft-${draftId}`,
    disabledReason,
    error: createError || active.error || list.error,
    select,
    newChat,
    setProject,
    send,
    async addProject(path: string) {
      setProject((await addRealProject(path)).id);
    },
  };
}
export type Workspace = ReturnType<typeof useWorkspace>;
