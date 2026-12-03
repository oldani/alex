import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { Reference, RefState } from "@earendil-works/chord";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/chord/context";
import { watchStore } from "@earendil-works/chord/react";
import type { NativeWatchable, Watchable } from "@earendil-works/chord/watch";
import type { ChatMeta } from "@alex/app/v1";
import {
  Chat,
  Transcript as TranscriptContract,
  type ChatBranches,
  type ChatComments,
  type ChatDraft,
} from "@plugins/chat/contract";
import {
  ConversationTranscript,
  type TranscriptItem,
} from "@/lib/conversation-transcript";
import { host, useOptionalHold } from "@/lib/chord";
import { errorMessage } from "@/lib/api";
import type { View, Transcript } from "./schemas";
import { viewValidator } from "./schemas";
import { entryLoader, loadAround } from "./transcript-loader";
export type Snapshot = {
  view?: View;
  meta?: ChatMeta;
  /** The whole conversation's usage, over every branch. */
  stats?: { tokens: number; cost: number };
  /** The current branch's context size. */
  context?: { contextTokens: number } | undefined;
  draft?: ChatDraft;
  /** The owner's unsent review comments. */
  comments?: ChatComments;
  branches?: ChatBranches;
  transcript?: Transcript;
  /** The shown transcript's failure ("" once it is live again). */
  transcriptError?: string;
  /**
   * A switch underway: the branch that becomes current once its transcript has a first view. Until then the previous
   * branch stays shown, stale; `error` is why the new one can't load yet.
   */
  switching?: { branch: string; error?: string } | undefined;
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
type BranchFields = Pick<Snapshot, "view" | "context" | "transcript">;
/**
 * One branch's held `Transcript`, with its own transcript cache: a switch holds another part, so two branches'
 * entries never mix.
 */
function branchPart(
  conversation: string,
  branch: string,
  update: (part: BranchPart, patch: BranchFields & { error?: string }) => void,
) {
  const ref = host.hold(TranscriptContract, { conversation, branch }, ctx);
  const transcript = new ConversationTranscript(entryLoader(ref));
  const part = {
    branch,
    ref,
    transcript,
    /** What this branch shows, kept while another branch is shown. */
    fields: {} as BranchFields,
    /** Follows the transcript; `release` stops it and lets the hold go. */
    connect() {
      const stops = [
        follow(ref.state, (state) => {
          if (state.kind === "failed")
            update(part, { error: state.cause.error.message });
          else if (state.kind === "live") update(part, { error: "" });
        }),
        follow(ref.view, (value) => {
          if (!viewValidator.check(value))
            return update(part, { error: "Invalid conversation view" });
          update(part, {
            view: value,
            transcript: { ...transcript.merge(value), docs: value.docs },
          });
        }),
        follow(ref.context, (context) => update(part, { context })),
      ];
      return () => {
        for (const stop of stops) stop();
        ref.release();
      };
    },
  };
  return part;
}
type BranchPart = ReturnType<typeof branchPart>;
/**
 * One held `Chat`'s state as a snapshot store, merged with the current branch's transcript. When the current branch
 * changes, the previous branch stays shown until the new one has its first view, so a switch never flashes blank.
 */
export function createReplica(
  chat: Reference<typeof Chat>,
  conversation: string,
) {
  let snapshot: Snapshot = {};
  const listeners = new Set<() => void>();
  const update = (patch: Partial<Snapshot>) => {
    snapshot = { ...snapshot, ...patch };
    for (const listener of listeners) listener();
  };
  let shown: { part: BranchPart; stop: () => void } | undefined;
  let next: { part: BranchPart; stop: () => void } | undefined;
  const fromPart = (
    part: BranchPart,
    { error, ...fields }: BranchFields & { error?: string },
  ) => {
    part.fields = { ...part.fields, ...fields };
    if (next?.part === part) {
      if (!part.fields.view)
        return error
          ? update({ switching: { branch: part.branch, error } })
          : undefined;
      // The new branch has its first view: show it, and let the old one go.
      shown?.stop();
      shown = next;
      next = undefined;
      return update({
        context: undefined,
        ...part.fields,
        switching: undefined,
        transcriptError: "",
      });
    }
    if (shown?.part === part)
      update(
        error === undefined ? fields : { ...fields, transcriptError: error },
      );
  };
  function hold(branch: string) {
    if ((next ?? shown)?.part.branch === branch) return;
    next?.stop();
    next = undefined;
    if (shown?.part.branch === branch) {
      update({ switching: undefined });
      return;
    }
    const part = branchPart(conversation, branch, fromPart);
    const value = { part, stop: () => {} };
    if (shown) {
      next = value;
      update({ switching: { branch } });
    } else shown = value;
    value.stop = part.connect();
  }
  async function load(gap?: Gap) {
    const part = shown?.part;
    if (!part) return;
    try {
      const result = gap
        ? await part.transcript.fillGap(gap, ctx)
        : await part.transcript.loadEarlier(ctx);
      fromPart(part, {
        transcript: { ...result, docs: part.fields.view?.docs ?? {} },
      });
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
        follow(chat.meta, (meta) => update({ meta })),
        follow(chat.stats, (stats) => update({ stats })),
        follow(chat.draft, (draft) => update({ draft })),
        follow(chat.comments, (comments) => update({ comments })),
        follow(chat.branches, (branches) => {
          update({ branches });
          hold(branches.current);
        }),
      ];
      return () => {
        for (const stop of stops) stop();
        next?.stop();
        shown?.stop();
        next = shown = undefined;
      };
    },
    getSnapshot: () => snapshot,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    /** Asks again for the transcript a switch is waiting for. */
    retrySwitch() {
      if (!next) return;
      update({ switching: { branch: next.part.branch } });
      next.part.ref.retry();
    },
    loadEarlier: () => load(),
    fillGap: (gap: Gap) => load(gap),
    /** Loads the entries around `entryId` (a search hit), leaving gaps to what was held. */
    async loadAround(entryId: number) {
      const part = shown?.part;
      const view = part?.fields.view;
      if (!part || !view) return;
      try {
        const result = await loadAround(
          part.transcript,
          part.ref,
          view,
          entryId,
          ctx,
        );
        fromPart(part, {
          transcript: { ...result, docs: part.fields.view?.docs ?? {} },
        });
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
  const replica = useMemo(
    () => chat && id !== undefined && createReplica(chat, id),
    [chat, id],
  );
  useEffect(() => (replica ? replica.connect() : undefined), [replica]);
  return replica || undefined;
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
