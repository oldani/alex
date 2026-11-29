import type { ChatMeta } from "@alex/app/v1";
import {
  ConversationTranscript,
  type ConversationView,
  type EntryLoader,
} from "@earendil-works/pi-durable";
import {
  Chat,
  Transcript,
  type BranchTree,
  type ChatBranches,
  type ChatComments,
  type ChatDraft,
  type ConfigureChange,
  type ReviewComment,
} from "@plugins/chat/contract";
import { createEffect, createMemo, createSignal } from "solid-js";
import { contract, createLive } from "@/lib/chord/primitives";
import { context, owner, ready, type Chord } from "./chord";
import {
  entriesValidator,
  viewValidator,
  type BranchView,
  type Gap,
} from "./conversation-view";

export type SendInput = {
  content: string;
  requestId: string;
  whenBusy: "steer" | "followUp";
  typed?: string;
  comments?: { id: string; text: string }[];
};

/** One open conversation's worker state. Holding it wakes the worker: hold it only for the conversation on screen. */
export type Conversation = {
  /** `failed` and `ended` say why in `error`. */
  status: () => "loading" | "live" | "failed" | "ended" | undefined;
  error: () => string;
  meta: () => ChatMeta | undefined;
  stats: () => { tokens: number; cost: number } | undefined;
  draft: () => ChatDraft | undefined;
  comments: () => ChatComments | undefined;
  branches: () => ChatBranches | undefined;
  /** The branch shown. During a switch it stays the previous one until the new one has a first view. */
  view: () => BranchView | undefined;
  /** A switch underway: the branch that becomes current, and why it can't load yet. */
  switching: () => { branch: string; error: string } | undefined;
  /** Why the shown branch's transcript can't follow its worker now; "" while it does. */
  transcriptError: () => string;
  loadEarlier(): Promise<void>;
  fillGap(gap: Gap): Promise<void>;
  /** Loads the entries around `entry` (a search hit far back), leaving gaps to what the page held. */
  loadAround(entry: number): Promise<void>;
  retry(): void;
  send(input: SendInput): Promise<{ submissionId: string }>;
  withdraw(submissionId: string): Promise<unknown>;
  stop(): Promise<{ restored: string[] }>;
  continueRun(requestId: string): Promise<unknown>;
  configure(change: ConfigureChange): Promise<ChatMeta>;
  saveDraft(text: string): Promise<unknown>;
  addComment(comment: ReviewComment): Promise<unknown>;
  updateComment(id: string, text: string): Promise<unknown>;
  removeComment(id: string): Promise<unknown>;
  tree(): Promise<BranchTree>;
  /** Continues at `entry`; `text` is the picked user message's, for the composer. */
  navigate(entry: number): Promise<{ branch: string; text: string | null }>;
  select(branch: string): Promise<unknown>;
};

export type ChatData = {
  /** Holds conversation `id()` while it is defined. Call it in a component. */
  useConversation(id: () => string | undefined): Conversation;
};

const INVALID = "Alex sent a conversation this page can't read. Reload it.";

export function chordChat(chord: Chord): ChatData {
  return {
    useConversation(id) {
      const chat = contract(chord, Chat, () => {
        const value = id();
        return value ? { conversation: value } : undefined;
      });
      const ref = () => {
        const held = chat.ref();
        return held && owner(held);
      };
      const branches = createLive(() => ref()?.branches);
      const transcript = contract(chord, Transcript, () => {
        const conversation = id();
        const branch = branches()?.current;
        return conversation && branch ? { conversation, branch } : undefined;
      });
      const branchRef = () => {
        const held = transcript.ref();
        return held && owner(held);
      };
      /** Every entry the page has of the held branch: one per hold, so two branches never mix. */
      const cache = createMemo(() => {
        const held = branchRef();
        if (!held) return undefined;
        const load: EntryLoader = async (query, limit, ctx) => {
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
          if (!entriesValidator.check(page)) throw new Error(INVALID);
          return {
            items: page.items as never,
            ...(page.next ? { next: { bound: page.next } } : {}),
          };
        };
        return new ConversationTranscript(load);
      });
      const raw = createLive(() => branchRef()?.view);
      const [shown, setShown] = createSignal<
        { conversation: string; view: BranchView } | undefined
      >(undefined, { ownedWrite: true });
      const [failure, setFailure] = createSignal("", { ownedWrite: true });
      const publish = (
        conversation: string,
        held: ConversationTranscript,
        merged: ReturnType<ConversationTranscript["merge"]>,
      ) =>
        setShown({
          conversation,
          view: {
            branch: merged.conversation.id,
            items: merged.items as BranchView["items"],
            docs: merged.docs as BranchView["docs"],
            newest: held.newest,
          },
        });
      createEffect(
        () => ({ view: raw(), held: cache(), conversation: id() }),
        ({ view, held, conversation }) => {
          if (!view || !held || !conversation) return;
          if (!viewValidator.check(view)) return void setFailure(INVALID);
          setFailure("");
          publish(conversation, held, held.merge(view as ConversationView));
        },
      );
      const view = () => {
        const value = shown();
        return value && value.conversation === id() ? value.view : undefined;
      };
      const page = async (
        read: (
          held: ConversationTranscript,
        ) => ReturnType<ConversationTranscript["loadEarlier"]>,
      ) => {
        const held = cache();
        const conversation = id();
        if (!held || !conversation) return;
        const merged = await read(held);
        if (cache() === held) publish(conversation, held, merged);
      };
      const call = async () => owner(await ready(chat.ref));
      /** Entries loaded on each side of a search hit. */
      const AROUND = 25;
      const loadAround = async (entry: number) => {
        const held = cache();
        const ref = branchRef();
        const conversation = id();
        if (!held || !ref || !conversation) return;
        const [earlier, later] = await Promise.all([
          ref.entries(
            { max: String(entry), order: "descending", limit: AROUND },
            context(),
          ),
          ref.entries(
            { min: String(entry + 1), order: "ascending", limit: AROUND },
            context(),
          ),
        ]);
        if (!entriesValidator.check(earlier) || !entriesValidator.check(later))
          throw new Error(INVALID);
        // The newest view of the same hold, read now: what arrived while this loaded (a run, the queue) stays.
        const latest = raw();
        if (
          cache() !== held ||
          id() !== conversation ||
          !viewValidator.check(latest)
        )
          return;
        const view = latest as ConversationView;
        const entries = [...[...earlier.items].reverse(), ...later.items];
        const oldest = entries[0];
        if (oldest) {
          // The view's own `before` belongs to its window: without an earlier page, this one starts the conversation.
          const { before: _before, ...rest } = view;
          held.merge({
            ...rest,
            entries: entries as never,
            ...(earlier.next ? { before: (oldest.id - 1) as never } : {}),
          });
        }
        publish(conversation, held, held.merge(view));
      };
      return {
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
        view,
        switching: () => {
          const next = branches()?.current;
          const now = view()?.branch;
          if (next === undefined || now === undefined || String(now) === next)
            return undefined;
          return { branch: next, error: transcript.error() };
        },
        transcriptError: () => failure() || (view() ? transcript.error() : ""),
        loadEarlier: () => page((held) => held.loadEarlier(context())),
        fillGap: (gap) => page((held) => held.fillGap(gap, context())),
        loadAround,
        retry: () => {
          chat.ref()?.retry();
          transcript.ref()?.retry();
        },
        send: async (input) => (await call()).send(input, context()),
        withdraw: async (submissionId) =>
          (await call()).withdraw({ submissionId }, context()),
        stop: async () => (await call()).stop({}, context()),
        continueRun: async (requestId) =>
          (await call()).continue({ requestId }, context()),
        configure: async (change) =>
          (await call()).configure(change, context()),
        saveDraft: async (text) =>
          (await call()).saveDraft({ text }, context()),
        addComment: async (comment) =>
          (await call()).addComment(comment, context()),
        updateComment: async (commentId, text) =>
          (await call()).updateComment({ id: commentId, text }, context()),
        removeComment: async (commentId) =>
          (await call()).removeComment({ id: commentId }, context()),
        tree: async () => (await call()).tree({}, context()),
        navigate: async (entry) =>
          (await call()).navigate({ entry: String(entry) }, context()),
        select: async (branch) => (await call()).select({ branch }, context()),
      };
    },
  };
}
