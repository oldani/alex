import { useState } from "react";
import { useRoute } from "wouter";
import type { UpdateConversationBody } from "@alex/protocol";
import { errorMessage } from "@/lib/api";
import type { ProjectsData } from "@/features/projects/use-projects";
import type { ConversationList } from "./use-conversation-list";
import {
  useConversationMeta,
  useReplica,
  useReplicaState,
} from "./use-conversation";
import * as commands from "./api";
import { isBusy } from "./selectors";

/**
 * The conversation named by the route: its live replica, metadata, and commands. Reads only stable
 * slices of the replica, so its consumers don't re-render on every streamed token.
 */
export function useActiveConversation(
  list: ConversationList,
  projects: ProjectsData,
) {
  const [, params] = useRoute("/c/:conversationId");
  const id = params?.conversationId;
  const replica = useReplica(id);
  const busy = useReplicaState(replica, (s) =>
    s.view ? isBusy(s.view.docs["pi.live"]) : undefined,
  );
  // Immutable patches keep unchanged documents, so this changes only with pi.agent.
  const agent = useReplicaState(replica, (s) => s.view?.docs["pi.agent"]);
  const liveError = useReplicaState(replica, (s) => s.error);
  const liveNotFound = useReplicaState(replica, (s) => !!s.notFound);
  const metadata = useConversationMeta(id, agent);
  const [error, setError] = useState("");
  const summary = list.conversations.find((row) => row.id === id);
  const running = busy ?? summary?.status === "working";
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
        !projects.projectsLoading &&
        !projects.projects.some((project) => project.id === summary.projectId)),
  };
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
    model: agent?.model ?? metadata.meta?.model,
    thinking: agent?.thinkingLevel ?? metadata.meta?.thinking,
    loading: !!id && !metadata.meta && !metadata.error && !liveError,
    notFound: !!metadata.notFound || liveNotFound,
    error: error || metadata.error || liveError || "",
    clearError: () => setError(""),
    reportError: (reason: unknown) => setError(errorMessage(reason)),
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
