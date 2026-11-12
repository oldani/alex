import { useState } from "react";
import { useRoute } from "wouter";
import type { UpdateConversationBody } from "@plugins/chat/contract";
import { errorMessage } from "@/lib/api";
import type { ProjectsData } from "@/features/projects/use-projects";
import type { ConversationList } from "./use-conversation-list";
import { useReplica, useReplicaState } from "./use-conversation";
import * as commands from "./commands";
import { isBusy } from "./selectors";

/**
 * The conversation named by the route: its live replica and commands. Everything shown comes from the
 * socket view (durable's documents plus Alex's) and the conversation list; it reads only stable
 * slices of the replica, so its consumers don't re-render on every streamed token.
 */
export function useActiveConversation(
  list: ConversationList,
  projects: ProjectsData,
) {
  const [, params] = useRoute("/c/:conversationId");
  const id = params?.conversationId;
  const replica = useReplica(id);
  // Immutable patches keep unchanged documents, so each slice changes only with its document.
  const doc = useReplicaState(replica, (s) => s.meta);
  const state = useReplicaState(replica, (s) => s.state);
  const busy = useReplicaState(replica, (s) =>
    s.view ? isBusy(s.view.docs["pi.live"]) : undefined,
  );
  const liveError = useReplicaState(replica, (s) => s.error);
  const ended = useReplicaState(replica, (s) => !!s.notFound);
  const notFound =
    ended ||
    (!!id && list.loaded && !list.conversations.some((row) => row.id === id));
  const [error, setError] = useState("");
  const running = !!busy;
  const updatedAt = list.conversations.find((row) => row.id === id)?.updatedAt;
  const conversation =
    id && doc
      ? {
          id,
          title: doc.title,
          projectId: doc.projectId,
          status: running
            ? ("working" as const)
            : doc.settled
              ? ("settled" as const)
              : ("waiting" as const),
          createdAt:
            list.conversations.find((row) => row.id === id)?.createdAt ?? 0,
          updatedAt: updatedAt ?? 0,
          projectMissing:
            doc.projectId !== null &&
            !projects.projectsLoading &&
            !projects.projects.some((project) => project.id === doc.projectId),
        }
      : undefined;
  /** Runs a command for this conversation, reporting its failure; resolves whether it succeeded. */
  async function run(action: (id: string) => Promise<unknown>) {
    if (!id) return false;
    setError("");
    try {
      await action(id);
      return true;
    } catch (reason) {
      setError(errorMessage(reason));
      return false;
    }
  }
  return {
    id,
    replica,
    conversation,
    running,
    model: doc?.model,
    thinking: doc?.thinking,
    loading: !!id && !doc && !liveError,
    workerFailed: state?.kind === "failed",
    retry: () => run(commands.retryWorker),
    notFound,
    error: error || liveError || "",
    clearError: () => setError(""),
    update: (change: UpdateConversationBody) =>
      run((id) => commands.updateConversation(id, change)),
    settle: () =>
      run((id) =>
        commands.updateConversation(id, {
          settled: conversation?.status !== "settled",
        }),
      ),
    rename: (title: string) =>
      run((id) => commands.updateConversation(id, { title })),
    stop: () => run(commands.abort),
    continueRun: () => run(commands.continueRun),
    withdraw: (submissionId: string) =>
      run((id) => commands.withdraw(id, submissionId)),
    remove: () => run(commands.deleteConversation),
    submit: (text: string, mode: "steer" | "followUp") =>
      run((id) => commands.submit(id, { content: text, mode })),
  };
}
export type ActiveConversation = ReturnType<typeof useActiveConversation>;
