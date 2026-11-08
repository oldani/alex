import { useEffect, useMemo, useSyncExternalStore } from "react";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import {
  ConversationTranscript,
  type TranscriptItem,
} from "@/lib/conversation-transcript";
import { createViewStore } from "@/lib/view-store";
import { socketClient } from "@/lib/socket";
import { errorMessage } from "@/lib/api";
import { viewValidator, type View, type Transcript } from "./schemas";
import { entryLoader } from "./transcript-loader";

export type Snapshot = {
  view?: View;
  transcript?: Transcript;
  error?: string;
  notFound?: boolean;
};
const EMPTY: Snapshot = {};
function createReplica(id: string) {
  const replica = createViewStore<View>();
  const transcript = new ConversationTranscript(entryLoader(id));
  let snapshot: Snapshot = {};
  const listeners = new Set<() => void>();
  function notify() {
    for (const listener of listeners) listener();
  }
  async function load(gap?: Gap) {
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
                // A malformed route ID can't name a conversation either.
                notFound: [
                  "conversation_not_found",
                  "conversation_deleted",
                  "bad_request",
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
    fillGap: (gap: Gap) => load(gap),
  };
}
export type Replica = ReturnType<typeof createReplica>;
export type Gap = Extract<TranscriptItem, { kind: "gap" }>;
/** The live replica of one conversation's view, connected while mounted. */
export function useReplica(id: string | undefined): Replica | undefined {
  const replica = useMemo(() => (id ? createReplica(id) : undefined), [id]);
  useEffect(() => replica?.connect(), [replica]);
  return replica;
}
const noop = () => () => {};
/**
 * Reads one slice of a replica. A component re-renders only when its slice changes, so only the
 * transcript and composer follow every streamed token. Slices must be stable (snapshot fields are).
 */
export function useReplicaState<T>(
  replica: Replica | undefined,
  select: (snapshot: Snapshot) => T,
): T {
  return useSyncExternalStore(replica?.subscribe ?? noop, () =>
    select(replica?.getSnapshot() ?? EMPTY),
  );
}
