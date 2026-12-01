import {
  ConversationTranscript,
  type ConversationView,
  type EntryLoader,
} from "@earendil-works/pi-durable";
import type { Context } from "@earendil-works/chord/context";
import type { ChatBranches } from "@plugins/chat/contract";
import { createEffect, createMemo, createSignal } from "solid-js";
import type { EntriesPage, EntriesQuery } from "@/data/chat";
import { context } from "@/data/chord";
import {
  UNREADABLE,
  viewValidator,
  type BranchView,
  type Gap,
} from "@/data/conversation-view";

/** Entries loaded on each side of a search hit. */
const AROUND = 25;

/**
 * What the page shows of the current branch: every entry it holds, merged from the worker's live window and the pages
 * it loaded earlier, with gaps between them. One cache per branch hold, so two branches never mix; during a switch the
 * previous branch stays shown until the new one has a first view.
 */
export function createTranscriptWindow(
  branch: {
    /** The held branch's entries, checked; a new function for each hold. */
    entries: () =>
      | ((query: EntriesQuery, ctx?: Context) => Promise<EntriesPage>)
      | undefined;
    /** The live window as the worker publishes it, unchecked. */
    view: () => unknown;
    error: () => string;
  },
  branches: () => ChatBranches | undefined,
) {
  const cache = createMemo(() => {
    const entries = branch.entries();
    if (!entries) return undefined;
    const load: EntryLoader = async (query, limit, ctx) => {
      const page = await entries(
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
      return {
        items: page.items as never,
        ...(page.next ? { next: { bound: page.next } } : {}),
      };
    };
    return new ConversationTranscript(load);
  });
  const [view, setView] = createSignal<BranchView | undefined>(undefined, {
    ownedWrite: true,
  });
  const [failure, setFailure] = createSignal("", { ownedWrite: true });
  const publish = (
    held: ConversationTranscript,
    merged: ReturnType<ConversationTranscript["merge"]>,
  ) =>
    setView({
      branch: merged.conversation.id,
      items: merged.items as BranchView["items"],
      docs: merged.docs as BranchView["docs"],
      newest: held.newest,
    });
  createEffect(
    () => ({ live: branch.view(), held: cache() }),
    ({ live, held }) => {
      if (!live || !held) return;
      if (!viewValidator.check(live)) return void setFailure(UNREADABLE);
      setFailure("");
      publish(held, held.merge(live as unknown as ConversationView));
    },
  );
  const page = async (
    read: (
      held: ConversationTranscript,
    ) => ReturnType<ConversationTranscript["loadEarlier"]>,
  ) => {
    const held = cache();
    if (!held) return;
    const merged = await read(held);
    if (cache() === held) publish(held, merged);
  };
  return {
    /** The branch shown. During a switch it stays the previous one until the new one has a first view. */
    view: view as () => BranchView | undefined,
    /** A switch underway: the branch that becomes current, and why it can't load yet. */
    switching: () => {
      const next = branches()?.current;
      const now = view()?.branch;
      if (next === undefined || now === undefined || String(now) === next)
        return undefined;
      return { branch: next, error: branch.error() };
    },
    /** Why the shown branch's transcript can't follow its worker now; "" while it does. */
    transcriptError: () => failure() || (view() ? branch.error() : ""),
    loadEarlier: () => page((held) => held.loadEarlier(context())),
    fillGap: (gap: Gap) => page((held) => held.fillGap(gap, context())),
    /** Loads the entries around `entry` (a search hit far back), leaving gaps to what the page held. */
    async loadAround(entry: number) {
      const held = cache();
      const entries = branch.entries();
      if (!held || !entries) return;
      const [earlier, later] = await Promise.all([
        entries({ max: String(entry), order: "descending", limit: AROUND }),
        entries({ min: String(entry + 1), order: "ascending", limit: AROUND }),
      ]);
      // The newest view of the same hold, read now: what arrived while this loaded (a run, the queue) stays.
      const latest = branch.view();
      if (cache() !== held || !viewValidator.check(latest)) return;
      const live = latest as unknown as ConversationView;
      const around = [...[...earlier.items].reverse(), ...later.items];
      const oldest = around[0];
      if (oldest) {
        // The view's own `before` belongs to its window: without an earlier page, this one starts the conversation.
        const { before: _before, ...rest } = live;
        held.merge({
          ...rest,
          entries: around as never,
          ...(earlier.next ? { before: (oldest.id - 1) as never } : {}),
        });
      }
      publish(held, held.merge(live));
    },
  };
}
