import { useEffect, useMemo, useSyncExternalStore } from "react";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import {
  ConversationTranscript,
  type TranscriptItem,
} from "@/lib/conversation-transcript";

import { errorMessage } from "@/lib/api";
import type { View, Transcript } from "./schemas";
import { entryLoader } from "./transcript-loader";

export type Snapshot = {
  view?: View;
  transcript?: Transcript;
  error?: string;
  notFound?: boolean;
};
const EMPTY: Snapshot = {};
function createReplica(id: string) {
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
    // The removed history endpoint surfaces its normal error; no interim socket adapter.
    connect: () => {
      void load();
    },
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
