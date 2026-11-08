import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import {
  ConversationTranscript,
  type TranscriptItem,
} from "@/lib/conversation-transcript";
import { createViewStore } from "@/lib/view-store";
import { socketClient } from "@/lib/socket";
import { api, ApiError, errorMessage } from "@/lib/api";
import {
  metaValidator,
  viewValidator,
  type View,
  type Transcript,
} from "./schemas";
import type { ConversationMeta } from "@alex/protocol";
import { entryLoader } from "./transcript-loader";

function createReplica(id: string) {
  const replica = createViewStore<View>();
  const transcript = new ConversationTranscript(entryLoader(id));
  let snapshot: {
    view?: View;
    transcript?: Transcript;
    error?: string;
    notFound?: boolean;
  } = {};
  const listeners = new Set<() => void>();
  function notify() {
    for (const listener of listeners) listener();
  }
  async function load(gap?: Extract<TranscriptItem, { kind: "gap" }>) {
    try {
      const result = gap
        ? await transcript.fillGap(gap, BACKGROUND_CONTEXT)
        : await transcript.loadEarlier(BACKGROUND_CONTEXT);
      snapshot = {
        ...snapshot,
        transcript: { ...result, docs: snapshot.view?.docs ?? {} },
      };
    } catch (error) {
      snapshot = { ...snapshot, error: errorMessage(error) };
    }
    notify();
  }
  return {
    connect: () =>
      socketClient.subscribe(
        { kind: "conversation", conversationId: id },
        {
          resume: () => transcript.resume,
          message(message) {
            if (message.t === "value" || message.t === "ops") {
              replica.apply(message);
              const view = replica.getSnapshot();
              if (!viewValidator.check(view))
                throw new Error("Invalid conversation view");
              snapshot = {
                view,
                transcript: { ...transcript.merge(view), docs: view.docs },
              };
              notify();
            } else if (message.t === "error") {
              snapshot = {
                ...snapshot,
                error: message.error.message,
                notFound: [
                  "conversation_not_found",
                  "conversation_deleted",
                ].includes(message.error.code),
              };
              notify();
            }
          },
        },
      ),
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    loadEarlier: () => load(),
    fillGap: (gap: Extract<TranscriptItem, { kind: "gap" }>) => load(gap),
  };
}
export function useConversation(id: string | undefined) {
  const replica = useMemo(() => (id ? createReplica(id) : undefined), [id]);
  const empty = useMemo<
    ReturnType<ReturnType<typeof createReplica>["getSnapshot"]>
  >(() => ({}), []);
  const state = useSyncExternalStore(
    replica?.subscribe ?? (() => () => {}),
    replica?.getSnapshot ?? (() => empty),
  );
  useEffect(() => replica?.connect(), [replica]);
  return {
    ...state,
    loadEarlier: replica?.loadEarlier,
    fillGap: replica?.fillGap,
  };
}
export function useConversationMeta(
  id: string | undefined,
  agentRevision: unknown,
  titleRevision?: string,
) {
  const [state, setState] = useState<{
    id: string;
    meta?: ConversationMeta;
    error?: string;
    notFound?: boolean;
  }>();
  const [revision, setRevision] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: committed agent/title changes and explicit retry refresh metadata.
  useEffect(() => {
    if (!id) return;
    const abort = new AbortController();
    api<unknown>(
      "GET",
      `/api/conversations/${encodeURIComponent(id)}`,
      undefined,
      abort.signal,
    )
      .then((value) => {
        if (!metaValidator.check(value))
          throw new Error("Invalid conversation metadata");
        if (!abort.signal.aborted) setState({ id, meta: value });
      })
      .catch((error) => {
        if (!abort.signal.aborted)
          setState({
            id,
            error: errorMessage(error),
            notFound:
              error instanceof ApiError &&
              [
                "conversation_not_found",
                "conversation_deleted",
                "bad_request",
              ].includes(error.code),
          });
      });
    return () => abort.abort();
  }, [id, agentRevision, titleRevision, revision]);
  return {
    ...(state?.id === id ? state : {}),
    refresh: () => setRevision((n) => n + 1),
  };
}
