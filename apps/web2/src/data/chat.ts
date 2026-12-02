import type { ConversationView, EntryLoader } from "@earendil-works/pi-durable";
import {
  Chat,
  Transcript,
  type ConfigureChange,
  type ReviewComment,
} from "@plugins/chat/contract";
import { createMemo } from "solid-js";
import { contract, createLive } from "@/lib/chord/primitives";
import { context, owner, ready, type Chord } from "./chord";
import {
  entriesValidator,
  UNREADABLE,
  viewValidator,
} from "./conversation-view";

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
      /** The current branch's entries, read on demand and checked: a new loader for each hold, so two never mix. */
      const load = createMemo((): EntryLoader | undefined => {
        const held = branchRef();
        if (!held) return undefined;
        return async (query, limit, ctx) => {
          const page = await held.entries(
            {
              limit,
              ...(query.minEntryId !== undefined
                ? { min: String(query.minEntryId) }
                : {}),
              ...(query.maxEntryId !== undefined
                ? { max: String(query.maxEntryId) }
                : {}),
              ...(query.order ? { order: query.order } : {}),
            },
            ctx,
          );
          if (!entriesValidator.check(page)) throw new Error(UNREADABLE);
          return {
            items: page.items as never,
            ...(page.next ? { next: { bound: page.next } } : {}),
          };
        };
      });
      const live = createLive(() => branchRef()?.view);
      const size = createLive(() => branchRef()?.context);
      /** The live window, checked: `unreadable` when the worker sent one this page can't read. */
      const checked = createMemo(() => {
        const value = live();
        if (value === undefined) return { view: undefined, unreadable: false };
        return viewValidator.check(value)
          ? { view: value as unknown as ConversationView, unreadable: false }
          : { view: undefined, unreadable: true };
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
        /** The whole conversation's spend, over every branch. */
        stats: createLive(() => ref()?.stats),
        draft: createLive(() => ref()?.draft),
        comments: createLive(() => ref()?.comments),
        branches,
        /**
         * The current branch: its entry loader, its live window (both checked), whether the worker sent a window this
         * page can't read, the context to load in, and why its hold failed ("" while it holds).
         */
        branch: {
          load,
          view: () => checked().view,
          /** Tokens in the branch's active context. */
          contextTokens: () => size()?.contextTokens,
          context: context(),
          unreadable: () => checked().unreadable,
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
