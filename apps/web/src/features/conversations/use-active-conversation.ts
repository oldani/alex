import { useCallback, useEffect, useMemo, useState } from "react";
import { useRoute } from "wouter";
import { PluginError } from "@alex/app/v1";
import type { SentDraft } from "@plugins/chat/contract";
import type { ConfigureChange } from "@plugins/chat/contract";
import { errorMessage } from "@/lib/api";
import type { ProjectsData } from "@/features/projects/use-projects";
import type { ConversationList } from "./use-conversation-list";
import { useReplica, useReplicaState } from "./use-conversation";
import * as commands from "./commands";
import { isBusy } from "./selectors";
import { useOutbox } from "@/features/composer/use-outbox";
import { restoreComposerText } from "@/features/composer/composer-text";
import { useConversationStart } from "@/features/composer/use-conversation-starts";

/**
 * The conversation named by the route: its live replica and commands. It reads only stable slices of the replica,
 * so its consumers don't re-render on every streamed token.
 */
export function useActiveConversation(
  list: ConversationList,
  projects: ProjectsData,
) {
  const [, params] = useRoute("/c/:conversationId/*?");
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
  const outbox = useOutbox(id, replica, setError);
  // A conversation this page is creating: shown with its first message before its row and worker exist.
  const start = useConversationStart(id);
  const startMessage = useMemo(
    () => (start ? [{ ...start.message, status: "sending" as const }] : []),
    [start],
  );
  // The live list holds only the newest rows, so a row missing from it is confirmed with the catalog. A deleted
  // conversation's hold is suspended, not failed (Chord 1.5.2), so its row leaving the list is the signal too.
  const row = id
    ? list.conversations.find((value) => value.id === id)
    : undefined;
  const listed = !!row;
  const check = !!id && !start && (!!failed || (list.loaded && !listed));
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
    id && start && !meta
      ? {
          id,
          title: start.message.text.trim().split("\n")[0]?.slice(0, 80) ?? "",
          projectId: start.projectId,
          status: "working" as const,
          projectMissing: false,
        }
      : id && meta
        ? {
            id,
            title: meta.title,
            projectId: meta.projectId,
            status: running
              ? ("working" as const)
              : (row?.settled ?? meta.settled)
                ? ("settled" as const)
                : ("waiting" as const),
            projectMissing:
              meta.projectId !== null &&
              !projects.projectsLoading &&
              !projects.projects.some(
                (project) => project.id === meta.projectId,
              ),
          }
        : undefined;
  const fail = useCallback(
    (reason: unknown) => setError(errorMessage(reason)),
    [],
  );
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
    /** The newest entry this owner has read, from the catalog's row. */
    readThrough: row?.readThrough,
    model: meta?.model ?? start?.model,
    thinking: meta?.thinking ?? start?.thinking,
    loading: !!id && !meta && !liveError,
    /** Created by this page and not confirmed by the server yet. */
    starting: !!start,
    workerFailed: !!failed && !notFound,
    retry: () => run(commands.retryWorker),
    notFound,
    error: error || liveError || "",
    clearError: () => setError(""),
    /** Configures the conversation; it rejects on failure (callers show it with `fail`). */
    configure: async (change: ConfigureChange) => {
      if (id) await commands.updateConversation(id, change);
    },
    fail,
    settle: () => {
      if (id) list.settle(id, conversation?.status !== "settled");
    },
    rename: (title: string) => {
      if (id) list.rename(id, title);
    },
    stop: () =>
      run(async (id) => {
        // What the outbox has not sent comes back to the composer, as the server's queued inputs do.
        restoreComposerText(
          id,
          outbox.takeUnsent().map((message) => message.draft.text),
        );
        const { restored } = await commands.stop(id);
        restoreComposerText(id, restored);
      }),
    continueRun: () => run(commands.continueRun),
    withdraw: (submissionId: string) =>
      run((id) => commands.withdraw(id, submissionId)),
    remove: () => run(commands.deleteConversation),
    /** Queues `text` in the outbox: it shows at once and is sent whenever the conversation is connected. */
    submit: (text: string, mode: commands.SendMode, draft: SentDraft) => {
      setError("");
      outbox.add(text, mode, draft);
    },
    pending: start ? startMessage : outbox.pending,
    pendingSubmissions: outbox.pendingSubmissions,
    pendingCommentIds: outbox.pendingCommentIds,
  };
}
export type ActiveConversation = ReturnType<typeof useActiveConversation>;
