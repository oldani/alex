import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { Held, RefState } from "@earendil-works/chord";
import type { Watchable, NativeWatchable } from "@earendil-works/chord/watch";
import {
  BACKGROUND_CONTEXT as ctx,
  withAbortSignal,
} from "@earendil-works/chord/context";
import { Chat, type ChatMeta } from "@plugins/chat/contract";
import {
  ConversationTranscript,
  type TranscriptItem,
} from "@/lib/conversation-transcript";
import { host, reloadForMismatch } from "@/lib/chord";
import { errorMessage } from "@/lib/api";
import type { View, Transcript } from "./schemas";
import { viewValidator } from "./schemas";
import { entryLoader } from "./transcript-loader";
export type Snapshot = {
  view?: View;
  meta?: ChatMeta;
  stats?: { contextTokens: number; cost: number };
  transcript?: Transcript;
  error?: string;
  notFound?: boolean;
  state?: RefState;
};
const EMPTY: Snapshot = {};
export type Gap = Extract<TranscriptItem, { kind: "gap" }>;
function createReplica(id: string) {
  let snapshot: Snapshot = {};
  let transcript: ConversationTranscript | undefined;
  const listeners = new Set<() => void>();
  const notify = () => {
    for (const listener of listeners) listener();
  };
  const update = (patch: Partial<Snapshot>) => {
    snapshot = { ...snapshot, ...patch };
    notify();
  };
  async function load(gap?: Gap) {
    if (!transcript) return;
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
    connect: () => {
      const abort = new AbortController(),
        context = withAbortSignal(abort.signal, ctx);
      const chat: Held<typeof Chat> = host.hold(
        Chat,
        { conversation: id },
        context,
      );
      const currentTranscript = new ConversationTranscript(entryLoader(chat));
      transcript = currentTranscript;
      const stops: Promise<() => Promise<unknown>>[] = [];
      function watch<T>(
        source: Watchable<T> | NativeWatchable<T>,
        take: (value: T) => void,
      ) {
        stops.push(
          source
            .watch(context)
            .then((watch) => {
              if (abort.signal.aborted) {
                void watch.stop();
                return async () => {};
              }
              try {
                take(watch.value);
              } catch {
                /* A held member has no value until live. */
              }
              watch.start(async (call) => {
                if (call.kind === "value" && !abort.signal.aborted)
                  take(call.value);
              });
              return () => watch.stop();
            })
            .catch(() => async () => {}),
        );
      }
      watch(chat.state, (state) => {
        if (state.kind === "failed") {
          if (state.cause.error.code === "contract_mismatch")
            reloadForMismatch();
          update({ state, error: state.cause.error.message });
        } else if (state.kind === "ended")
          update({ state, notFound: true, error: "Conversation deleted" });
        else update({ state, error: "" });
      });
      watch(chat.view, (value) => {
        if (!viewValidator.check(value)) {
          update({ error: "Invalid conversation view" });
          return;
        }
        update({
          view: value,
          transcript: { ...currentTranscript.merge(value), docs: value.docs },
        });
      });
      watch(chat.meta, (meta) => update({ meta }));
      watch(chat.stats, (stats) => update({ stats }));
      return () => {
        abort.abort();
        chat.release();
        void Promise.allSettled(stops.map(async (stop) => (await stop)()));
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
  };
}
export type Replica = ReturnType<typeof createReplica>;
/** Chord 1.5.2's useHold has no disabled form: the draft must not hold or start a worker. */
export function useReplica(id: string | undefined): Replica | undefined {
  const replica = useMemo(() => (id ? createReplica(id) : undefined), [id]);
  useEffect(() => replica?.connect(), [replica]);
  return replica;
}
const noop = () => () => {};
export function useReplicaState<T>(
  replica: Replica | undefined,
  select: (snapshot: Snapshot) => T,
): T {
  return useSyncExternalStore(replica?.subscribe ?? noop, () =>
    select(replica?.getSnapshot() ?? EMPTY),
  );
}
