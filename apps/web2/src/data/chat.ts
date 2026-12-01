import {
  Chat,
  Transcript,
  type ConfigureChange,
  type ReviewComment,
} from "@plugins/chat/contract";
import { createMemo } from "solid-js";
import { contract, createLive } from "@/lib/chord/primitives";
import { context, owner, ready, type Chord } from "./chord";
import { entriesValidator, UNREADABLE, type Entry } from "./conversation-view";

export type SendInput = {
  content: string;
  requestId: string;
  whenBusy: "steer" | "followUp";
  typed?: string;
  comments?: { id: string; text: string }[];
};

export type ChatData = ReturnType<typeof chordChat>;
/** One open conversation's worker state. Holding it wakes the worker: hold it only for the conversation on screen. */
export type Conversation = ReturnType<ChatData["useConversation"]>;

/** A page of a branch's entries: up to `limit` from `min` or `max`, in `order`. */
export type EntriesQuery = {
  limit: number;
  min?: string;
  max?: string;
  order?: "ascending" | "descending";
};
export type EntriesPage = { items: Entry[]; next?: string };

export function chordChat(chord: Chord) {
  return {
    /** Holds conversation `id` for the caller's lifetime. Call it in a component or a conversation's state. */
    useConversation(id: string) {
      const chat = contract(chord, Chat, () => ({ conversation: id }));
      const ref = () => {
        const held = chat.ref();
        return held && owner(held);
      };
      const branches = createLive(() => ref()?.branches);
      const transcript = contract(chord, Transcript, () => {
        const branch = branches()?.current;
        return branch ? { conversation: id, branch } : undefined;
      });
      const branchRef = () => {
        const held = transcript.ref();
        return held && owner(held);
      };
      /** The current branch's entries, read on demand and checked: a new function for each hold. */
      const entries = createMemo(() => {
        const held = branchRef();
        if (!held) return undefined;
        return async (query: EntriesQuery, ctx = context()) => {
          const page = await held.entries(query, ctx);
          if (!entriesValidator.check(page)) throw new Error(UNREADABLE);
          return page as EntriesPage;
        };
      });
      const call = async () => owner(await ready(chat.ref));
      return {
        /** `failed` and `ended` say why in `error`. */
        status: () => chat.state()?.kind,
        error: () => {
          const state = chat.state();
          if (state?.kind === "ended") return "This conversation was deleted.";
          return chat.error();
        },
        meta: createLive(() => ref()?.meta),
        stats: createLive(() => ref()?.stats),
        draft: createLive(() => ref()?.draft),
        comments: createLive(() => ref()?.comments),
        branches,
        /** The current branch: its entries, its live view as the worker publishes it (unchecked), and why it can't load. */
        branch: {
          entries,
          view: createLive(() => branchRef()?.view) as () => unknown,
          error: transcript.error,
        },
        retry: () => {
          chat.ref()?.retry();
          transcript.ref()?.retry();
        },
        send: async (input: SendInput) => (await call()).send(input, context()),
        withdraw: async (submissionId: string) =>
          (await call()).withdraw({ submissionId }, context()),
        stop: async () => (await call()).stop({}, context()),
        continueRun: async (requestId: string) =>
          (await call()).continue({ requestId }, context()),
        configure: async (change: ConfigureChange) =>
          (await call()).configure(change, context()),
        saveDraft: async (text: string) =>
          (await call()).saveDraft({ text }, context()),
        addComment: async (comment: ReviewComment) =>
          (await call()).addComment(comment, context()),
        updateComment: async (commentId: string, text: string) =>
          (await call()).updateComment({ id: commentId, text }, context()),
        removeComment: async (commentId: string) =>
          (await call()).removeComment({ id: commentId }, context()),
        tree: async () => (await call()).tree({}, context()),
        /** Continues at `entry`; `text` is the picked user message's, for the composer. */
        navigate: async (entry: number) =>
          (await call()).navigate({ entry: String(entry) }, context()),
        select: async (branch: string) =>
          (await call()).select({ branch }, context()),
      };
    },
  };
}
