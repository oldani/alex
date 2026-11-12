import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { Held, RefState } from "@earendil-works/chord";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { watchStore } from "@earendil-works/chord/react";
import type { NativeWatchable, Watchable } from "@earendil-works/chord/watch";
import type { ChatMeta } from "@alex/app/v1";
import { Chat, type ChatDraft } from "@plugins/chat/contract";
import {
  ConversationTranscript,
  type TranscriptItem,
} from "@/lib/conversation-transcript";
import { useOptionalHold } from "@/lib/chord";
import { errorMessage } from "@/lib/api";
import type { View, Transcript } from "./schemas";
import { viewValidator } from "./schemas";
import { entryLoader, loadAround } from "./transcript-loader";
export type Snapshot = {
  view?: View;
  meta?: ChatMeta;
  stats?: { contextTokens: number; cost: number };
  draft?: ChatDraft;
  transcript?: Transcript;
  error?: string;
  ended?: boolean;
  state?: RefState;
};
const EMPTY: Snapshot = {};
export type Gap = Extract<TranscriptItem, { kind: "gap" }>;
/** Calls `take` with each value of `source` while subscribed; returns the unsubscribe. */
function follow<T>(
  source: Watchable<T> | NativeWatchable<T>,
  take: (value: T) => void,
) {
  const store = watchStore(source);
  return store.subscribe(() => {
    const value = store.snapshot();
    if (value !== undefined) take(value);
  });
}
/** One held `Chat`'s state as a snapshot store, with its transcript merged from the view and paged by `entries`. */
function createReplica(chat: Held<typeof Chat>) {
  let snapshot: Snapshot = {};
  const transcript = new ConversationTranscript(entryLoader(chat));
  const listeners = new Set<() => void>();
  const update = (patch: Partial<Snapshot>) => {
    snapshot = { ...snapshot, ...patch };
    for (const listener of listeners) listener();
  };
  async function load(gap?: Gap) {
    try {
      const result = gap
        ? await transcript.fillGap(gap, ctx)
        : await transcript.loadEarlier(ctx);
      update({ transcript: { ...result, docs: snapshot.view?.docs ?? {} } });
    } catch (error) {
      update({ error: errorMessage(error) });
    }
  }
  return {
    chat,
    connect: () => {
      const stops = [
        follow(chat.state, (state) => {
          if (state.kind === "failed")
            update({ state, error: state.cause.error.message });
          else if (state.kind === "ended")
            update({ state, ended: true, error: "Conversation deleted" });
          else update({ state, error: "" });
        }),
        follow(chat.view, (value) => {
          if (!viewValidator.check(value))
            return update({ error: "Invalid conversation view" });
          update({
            view: value,
            transcript: { ...transcript.merge(value), docs: value.docs },
          });
        }),
        follow(chat.meta, (meta) => update({ meta })),
        follow(chat.stats, (stats) => update({ stats })),
        follow(chat.draft, (draft) => update({ draft })),
      ];
      return () => {
        for (const stop of stops) stop();
      };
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
    /** Loads the entries around `entryId` (a search hit), leaving gaps to what was held. */
    async loadAround(entryId: number) {
      const view = snapshot.view;
      if (!view) return;
      try {
        const result = await loadAround(transcript, chat, view, entryId, ctx);
        update({ transcript: { ...result, docs: snapshot.view?.docs ?? {} } });
      } catch (error) {
        update({ error: errorMessage(error) });
      }
    },
  };
}
export type Replica = ReturnType<typeof createReplica>;
/** The routed conversation's replica; none (and no worker started) without an ID. */
export function useReplica(id: string | undefined): Replica | undefined {
  const chat = useOptionalHold(
    Chat,
    id === undefined ? undefined : { conversation: id },
  );
  const replica = useMemo(() => chat && createReplica(chat), [chat]);
  useEffect(() => replica?.connect(), [replica]);
  return replica;
}
const noop = () => () => {};
/**
 * Reads one slice of a replica. A component re-renders only when its slice changes, so only the transcript and
 * composer follow every streamed token. Slices must be stable (snapshot fields are).
 */
export function useReplicaState<T>(
  replica: Replica | undefined,
  select: (snapshot: Snapshot) => T,
): T {
  return useSyncExternalStore(replica?.subscribe ?? noop, () =>
    select(replica?.getSnapshot() ?? EMPTY),
  );
}
