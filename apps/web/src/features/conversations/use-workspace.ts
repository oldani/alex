import { useState } from "react";
import { useLocation, useSearch } from "wouter";
import { useProjects } from "@/features/projects/use-projects";
import { useWorktrees } from "@/features/worktrees/use-worktrees";
import { useWorktreeDraft } from "@/features/worktrees/use-worktree-draft";
import { addProject as addRealProject } from "@/features/projects/commands";
import { uuidv7 } from "@/lib/ids";
import { conversationStarts } from "@/features/composer/conversation-start";
import { useConversationStarts } from "@/features/composer/use-conversation-starts";
import { outgoingMessage } from "@/features/composer/use-outbox";
import { commentsMessage, type SentComments } from "@/features/files/comments";
import { removeSentPreviewComments } from "@/features/files/preview-comments";
import { useConversationReview } from "@/features/reviews/use-reviews";
import { useActiveConversation } from "./use-active-conversation";
import { useConversationList } from "./use-conversation-list";
import { useModelChoice } from "./use-model-choice";
import type * as commands from "./commands";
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
  const search = new URLSearchParams(useSearch());
  const requested = search.get("project");
  /** The ID the draft's conversation will have: the draft's identity until it starts, then the conversation's. */
  const [nextId, setNextId] = useState(uuidv7);
  const [createError, setCreateError] = useState("");
  useConversationStarts(setCreateError, (fields, reason) =>
    worktree.restore(fields, reason),
  );
  const worktrees = useWorktrees();
  const projectId = active.conversation
    ? active.conversation.projectId
    : requested === "none"
      ? null
      : requested;
  const project = projects.projects.find((row) => row.id === projectId);
  const source = resourceSource(active.id, projectId);
  const resources = useResources(source);
  // A new conversation in a git project may work in its own worktree; the URL keeps the choice, not its fields.
  const worktree = useWorktreeDraft({
    nextId,
    projectId,
    available: !active.id && project?.kind === "git",
    enabled: search.get("worktree") === "1",
    setEnabled: (enabled) => goToDraft(projectId, enabled),
  });
  /** The review the open conversation is, if it is one. */
  const review = useConversationReview(active.id) ?? undefined;
  /** The worktree of the open conversation, if it has or had one: a review works in its parent's. */
  const ownWorktree = worktrees.of(active.id);
  const activeWorktree =
    ownWorktree ?? (review ? worktrees.of(review.parent) : undefined);

  const goToDraft = (next: string | null, inWorktree = false) =>
    navigate(
      `/?project=${encodeURIComponent(next ?? "none")}${inWorktree ? "&worktree=1" : ""}`,
    );
  const select = (id: string) => navigate(`/c/${encodeURIComponent(id)}`);
  function setProject(next: string | null) {
    if (active.id) return;
    worktree.reset();
    goToDraft(next);
  }
  function newChat() {
    choice.reset();
    setNextId(uuidv7());
    setCreateError("");
    worktree.reset();
    active.clearError();
    const only = list.filter.length === 1 ? list.filter[0] : undefined;
    goToDraft(only === undefined ? projectId : only === "none" ? null : only);
  }
  /** Sends what the owner typed, with `sent` comments after it in a `<review-comments>` block. */
  async function send(
    text: string,
    mode: commands.SendMode,
    sent?: SentComments,
  ) {
    const { model } = choice;
    if (!model || !choice.selectedModel || !choice.thinking) return false;
    const comments = sent?.comments ?? [];
    const full = commentsMessage(text, comments, sent?.outdated);
    if (active.id) {
      active.submit(
        full,
        mode,
        comments.length
          ? {
              typed: text,
              comments: comments.map(({ id, text }) => ({ id, text })),
            }
          : undefined,
      );
      return true;
    }
    setCreateError("");
    // The page chooses the ID and opens the conversation at once; its create runs whenever the page is connected.
    const id = nextId;
    setNextId(uuidv7());
    const fields = worktree.take();
    conversationStarts.add({
      id,
      projectId,
      worktree: fields,
      model,
      thinking: choice.thinking,
      message: {
        ...outgoingMessage(uuidv7(), full, mode),
        ...(comments.length ? { typed: text } : {}),
      },
      // The preview's comments aren't on the server: a refused start puts them back.
      ...(comments.length && projectId
        ? { comments: { project: projectId, comments } }
        : {}),
    });
    // Only what was sent: comments added or edited while it was prepared stay.
    if (comments.length && projectId)
      removeSentPreviewComments(projectId, comments);
    select(id);
    return true;
  }
  function disabledReason() {
    if (choice.modelsLoading) return "Loading models…";
    if (choice.models.length === 0) return "Connect a provider to start.";
    if (choice.missing)
      return `${choice.missing.providerName} ${choice.missing.modelId} isn't available. Choose another model.`;
    if (!choice.selectedModel) return "Choose a model.";
    if (!choice.thinking) return "Choose a thinking level.";
    const projectGone =
      project?.missing ||
      (!active.id && projectId && !project && !projects.projectsLoading);
    if (projectGone) return "Project folder not found. Choose another project.";
    if (activeWorktree?.state === "removed" || activeWorktree?.missing)
      return "This conversation's worktree was removed. Start a new conversation.";
    return active.id ? "" : worktree.blocked();
  }
  return {
    projects,
    list,
    active,
    choice,
    project,
    projectId,
    /** The project a draft's Files and Changes panels preview. */
    preview: !active.id && project && !project.missing ? project : undefined,
    worktrees,
    /** The new conversation's worktree choice. */
    worktree,
    activeWorktree,
    /** The open conversation works in another conversation's worktree. */
    sharedWorktree: !ownWorktree && !!activeWorktree,
    review,
    /** Where the composer's `@` files, commands, and the Resources panel come from. */
    source,
    resources,
    nextId,
    composerKey: active.id ?? `draft-${nextId}`,
    disabledReason: disabledReason(),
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
