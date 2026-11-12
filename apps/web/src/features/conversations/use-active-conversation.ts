import { useEffect, useState } from "react";
import { useRoute } from "wouter";
import { PluginError } from "@alex/app/v1";
import type { ConfigureChange } from "@plugins/chat/contract";
import { errorMessage } from "@/lib/api";
import type { ProjectsData } from "@/features/projects/use-projects";
import type { ConversationList } from "./use-conversation-list";
import { useReplica, useReplicaState } from "./use-conversation";
import * as commands from "./commands";
import { isBusy } from "./selectors";

/**
 * The conversation named by the route: its live replica and commands. It reads only stable slices of the replica,
 * so its consumers don't re-render on every streamed token.
 */
export function useActiveConversation(
  list: ConversationList,
  projects: ProjectsData,
) {
  const [, params] = useRoute("/c/:conversationId");
  const id = params?.conversationId;
  const replica = useReplica(id);
  const meta = useReplicaState(replica, (s) => s.meta);
  const state = useReplicaState(replica, (s) => s.state);
  const busy = useReplicaState(replica, (s) =>
    s.view ? isBusy(s.view.docs["pi.live"]) : undefined,
  );
  const liveError = useReplicaState(replica, (s) => s.error);
  const ended = useReplicaState(replica, (s) => !!s.ended);
  const failed = state?.kind === "failed" ? state.cause.error : undefined;
  const [error, setError] = useState("");
  // The live list holds only the newest rows, so a row missing from it is confirmed with the catalog. A deleted
  // conversation's hold is suspended, not failed (Chord 1.5.2), so its row leaving the list is the signal too.
  const listed = !!id && list.conversations.some((row) => row.id === id);
  const check = !!id && (!!failed || (list.loaded && !listed));
  const [missing, setMissing] = useState<string>();
  useEffect(() => {
    if (!id || !check) return;
    let current = true;
    commands.getConversation(id).then(
      () => {},
      (reason) => {
        if (
          current &&
          reason instanceof PluginError &&
          reason.code === "conversation_not_found"
        )
          setMissing(id);
      },
    );
    return () => {
      current = false;
    };
  }, [id, check]);
  const notFound = ended || (!!id && missing === id);
  const running = !!busy;
  const conversation =
    id && meta
      ? {
          id,
          title: meta.title,
          projectId: meta.projectId,
          status: running
            ? ("working" as const)
            : meta.settled
              ? ("settled" as const)
              : ("waiting" as const),
          projectMissing:
            meta.projectId !== null &&
            !projects.projectsLoading &&
            !projects.projects.some((project) => project.id === meta.projectId),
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
    model: meta?.model,
    thinking: meta?.thinking,
    loading: !!id && !meta && !liveError,
    workerFailed: !!failed && !notFound,
    retry: () => run(commands.retryWorker),
    notFound,
    error: error || liveError || "",
    clearError: () => setError(""),
    update: (change: ConfigureChange) =>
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
    submit: (text: string, mode: commands.SendMode) =>
      run((id) => commands.submit(id, text, mode)),
  };
}
export type ActiveConversation = ReturnType<typeof useActiveConversation>;
